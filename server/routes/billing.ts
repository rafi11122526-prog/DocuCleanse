import crypto from 'node:crypto';
import express from 'express';
import {
  applyBillingUpgrade,
  applySubscriptionCanceled,
  db,
  exhaustFreeQuotaForTesting,
  recordBillingAuditEvent,
  resetAccountToFreeForTesting,
} from '../db.ts';
import {
  resolveAuthoritativeQuota,
  resolveUserId,
  VALID_PADDLE_LIVE_ID_RE,
} from '../middleware/monetization.ts';

export const billingRouter = express.Router();

const PADDLE_LIVE_API_BASE = 'https://api.paddle.com';
const PRODUCTION_BASE_URL = 'https://docucleans.com';

// Public, browser-safe Paddle Live catalog identifiers (env vars always take precedence).
// Private server secrets (PADDLE_API_KEY, PADDLE_WEBHOOK_SECRET) are NEVER stored in code.
const PUBLIC_PADDLE_LIVE_CLIENT_TOKEN = 'live_34e16e01b14989e1468f5467513';
const PUBLIC_PADDLE_LIVE_PRO_PRICE_ID = 'pri_01m8p6f54j4ffx47m8sprx9nnb';
const PUBLIC_PADDLE_LIVE_TOKEN_PACK_PRICE_ID = 'pri_01m8p6srwrqrmwqsqv3n4tmjxw';

function cleanEnvValue(value: string | undefined): string {
  if (!value) return '';
  return value.trim().replace(/^['"‘’“”]+|['"‘’“”]+$/g, '').trim();
}

function isConfiguredValue(value: string | undefined): boolean {
  const trimmed = cleanEnvValue(value);
  if (!trimmed) return false;
  return !/placeholder|your_server_api_key|your_client_token|my_app_url/i.test(trimmed);
}

interface LivePaddleConfigStatus {
  apiKey: string | null;
  apiKeyIsSandbox: boolean;
  webhookSecret: string | null;
  clientToken: string | null;
  clientTokenIsSandbox: boolean;
  proPriceId: string | null;
  tokenPackPriceId: string | null;
  missingConfig: string[];
  checkoutReady: boolean;
  isFullyConfigured: boolean;
}

function getLivePaddleConfig(): LivePaddleConfigStatus {
  const rawApiKey = cleanEnvValue(process.env.PADDLE_API_KEY);
  const apiKeyIsSandbox = rawApiKey.startsWith('pdl_sdbx_');
  const apiKey =
    isConfiguredValue(rawApiKey) && !apiKeyIsSandbox && rawApiKey.startsWith('pdl_live_')
      ? rawApiKey
      : null;

  const rawWebhookSecret = cleanEnvValue(
    process.env.PADDLE_WEBHOOK_SECRET || process.env.PADDLE_WEBHOOK_SECRET_KEY
  );
  const webhookSecret =
    isConfiguredValue(rawWebhookSecret) && /^(?:pdl_)?ntfset_\S{8,}$/.test(rawWebhookSecret)
      ? rawWebhookSecret
      : null;

  const rawClientToken =
    cleanEnvValue(process.env.VITE_PADDLE_CLIENT_TOKEN || process.env.PADDLE_CLIENT_TOKEN) ||
    PUBLIC_PADDLE_LIVE_CLIENT_TOKEN;
  const clientTokenIsSandbox = rawClientToken.startsWith('test_');
  const clientToken =
    isConfiguredValue(rawClientToken) &&
    !clientTokenIsSandbox &&
    /^live_[a-zA-Z0-9_-]{20,}$/.test(rawClientToken)
      ? rawClientToken
      : null;

  const rawProPrice =
    cleanEnvValue(process.env.VITE_PADDLE_PRO_PRICE_ID || process.env.PADDLE_PRO_PRICE_ID) ||
    PUBLIC_PADDLE_LIVE_PRO_PRICE_ID;
  const proPriceId =
    isConfiguredValue(rawProPrice) && /^pri_[a-zA-Z0-9]{16,}$/.test(rawProPrice)
      ? rawProPrice
      : null;

  const rawTokenPackPrice =
    cleanEnvValue(
      process.env.VITE_PADDLE_TOKEN_PACK_PRICE_ID || process.env.PADDLE_TOKEN_PACK_PRICE_ID
    ) || PUBLIC_PADDLE_LIVE_TOKEN_PACK_PRICE_ID;
  const tokenPackPriceId =
    isConfiguredValue(rawTokenPackPrice) && /^pri_[a-zA-Z0-9]{16,}$/.test(rawTokenPackPrice)
      ? rawTokenPackPrice
      : null;

  const missingConfig: string[] = [];
  if (!apiKey) {
    missingConfig.push(
      apiKeyIsSandbox
        ? 'PADDLE_API_KEY (currently a sandbox pdl_sdbx_ key — replace with a Live pdl_live_ key)'
        : 'PADDLE_API_KEY (Live API key starting with pdl_live_)'
    );
  }
  if (!webhookSecret) {
    missingConfig.push(
      'PADDLE_WEBHOOK_SECRET (Live Notification secret starting with pdl_ntfset_ or ntfset_)'
    );
  }
  if (!clientToken) {
    missingConfig.push(
      clientTokenIsSandbox
        ? 'VITE_PADDLE_CLIENT_TOKEN (currently a sandbox test_ token — replace with a Live live_ token)'
        : 'VITE_PADDLE_CLIENT_TOKEN (Live client-side token starting with live_)'
    );
  }
  if (!proPriceId) {
    missingConfig.push('VITE_PADDLE_PRO_PRICE_ID (Live $29/mo Pro Price ID starting with pri_)');
  }
  if (!tokenPackPriceId) {
    missingConfig.push('VITE_PADDLE_TOKEN_PACK_PRICE_ID (Live $5 Token Pack Price ID starting with pri_)');
  }

  // Browser Paddle.js live checkout can open as soon as the live client token & live price IDs are ready.
  const checkoutReady = Boolean(clientToken && (proPriceId || tokenPackPriceId));
  const isFullyConfigured = Boolean(
    apiKey && webhookSecret && clientToken && proPriceId && tokenPackPriceId
  );

  return {
    apiKey,
    apiKeyIsSandbox,
    webhookSecret,
    clientToken,
    clientTokenIsSandbox,
    proPriceId,
    tokenPackPriceId,
    missingConfig,
    checkoutReady,
    isFullyConfigured,
  };
}

/**
 * Verifies Paddle Billing `Paddle-Signature` header (`ts=<unix>;h1=<hmac_sha256_hex>`)
 * using HMAC SHA-256 over `${ts}:${rawBody}` with PADDLE_WEBHOOK_SECRET.
 * Supports multiple `h1` signatures during Paddle secret rotation and enforces a 5-minute replay window.
 */
function verifyPaddleSignature(
  rawBody: string,
  signatureHeader: string | undefined,
  secretKey: string
): boolean {
  if (!signatureHeader || !secretKey) return false;

  let ts: string | null = null;
  const h1Signatures: string[] = [];

  for (const segment of signatureHeader.split(';')) {
    const [k, ...rest] = segment.trim().split('=');
    const val = rest.join('=').trim();
    if (k === 'ts' && val) {
      ts = val;
    } else if (k === 'h1' && /^[a-f0-9]{64}$/i.test(val)) {
      h1Signatures.push(val);
    }
  }

  if (!ts || h1Signatures.length === 0) return false;

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || Math.abs(Math.floor(Date.now() / 1000) - tsNum) > 300) {
    return false;
  }

  const signedPayload = `${ts}:${rawBody}`;
  const expectedHex = crypto
    .createHmac('sha256', secretKey)
    .update(signedPayload, 'utf8')
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return h1Signatures.some((sig) => {
    const receivedBuf = Buffer.from(sig, 'hex');
    return expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);
  });
}

function resolveCheckoutUrl(req: express.Request): string {
  const candidates = [
    process.env.PADDLE_CHECKOUT_URL,
    PRODUCTION_BASE_URL,
    req.get('origin'),
    process.env.APP_URL,
    req.get('x-forwarded-host')
      ? `${req.get('x-forwarded-proto') || 'https'}://${req.get('x-forwarded-host')}`
      : undefined,
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const trimmed = cleanEnvValue(candidate);
    if (!trimmed || /^MY_APP_URL$/i.test(trimmed)) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Ignore malformed URL candidate
    }
  }
  return PRODUCTION_BASE_URL;
}

/**
 * Public, non-secret Live Billing configuration & readiness status.
 * Never returns private secrets (PADDLE_API_KEY / PADDLE_WEBHOOK_SECRET).
 */
billingRouter.get('/config', (_req, res) => {
  const cfg = getLivePaddleConfig();
  res.json({
    environment: 'production' as const,
    liveMode: true,
    baseUrl: PRODUCTION_BASE_URL,
    isConfigured: cfg.isFullyConfigured,
    checkoutReady: cfg.checkoutReady,
    clientToken: cfg.clientToken,
    proPriceId: cfg.proPriceId,
    tokenPackPriceId: cfg.tokenPackPriceId,
    webhookPath: '/api/billing/webhook',
    webhookUrl: `${PRODUCTION_BASE_URL}/api/billing/webhook`,
    checks: {
      apiKey: {
        configured: Boolean(cfg.apiKey),
        isSandboxKey: cfg.apiKeyIsSandbox,
      },
      webhookSecret: {
        configured: Boolean(cfg.webhookSecret),
      },
      clientToken: {
        configured: Boolean(cfg.clientToken),
        isSandboxToken: cfg.clientTokenIsSandbox,
      },
      proPriceId: {
        configured: Boolean(cfg.proPriceId),
      },
      tokenPackPriceId: {
        configured: Boolean(cfg.tokenPackPriceId),
      },
    },
    missingConfig: cfg.missingConfig,
  });
});

/**
 * Creates a LIVE Paddle Billing transaction via https://api.paddle.com/transactions
 * so Paddle Checkout receives a server-verified live transactionId bound to userId & plan.
 */
billingRouter.post('/checkout', async (req, res) => {
  const userId = resolveUserId(req);
  const { plan = 'pro' } = req.body as {
    plan?: 'pro' | 'token_pack';
  };

  if (plan !== 'pro' && plan !== 'token_pack') {
    res.status(400).json({ error: 'Invalid plan selected. Choose "pro" or "token_pack".' });
    return;
  }

  const cfg = getLivePaddleConfig();
  const priceId = plan === 'pro' ? cfg.proPriceId : cfg.tokenPackPriceId;
  const amountCents = plan === 'pro' ? 2900 : 500;
  const checkoutUrl = resolveCheckoutUrl(req);

  if (!cfg.apiKey || !cfg.clientToken || !priceId) {
    res.status(503).json({
      error: 'LIVE_BILLING_NOT_CONFIGURED',
      code: 'LIVE_BILLING_NOT_CONFIGURED',
      message:
        'Live Paddle Billing credentials are not fully configured yet. Add your Live Paddle keys in AI Studio Secrets to accept real payments.',
      missingConfig: cfg.missingConfig,
      environment: 'production',
      liveMode: true,
    });
    return;
  }

  const createLiveTransaction = async (includeCheckoutUrl: boolean) => {
    const payload: Record<string, unknown> = {
      items: [{ price_id: priceId, quantity: 1 }],
      custom_data: {
        userId,
        plan,
      },
    };
    if (includeCheckoutUrl && checkoutUrl) {
      payload.checkout = { url: checkoutUrl };
    }
    return fetch(`${PADDLE_LIVE_API_BASE}/transactions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  };

  try {
    let paddleRes = await createLiveTransaction(Boolean(checkoutUrl));

    if (!paddleRes.ok && checkoutUrl) {
      const firstErr = (await paddleRes.clone().json().catch(() => null)) as {
        error?: { code?: string; detail?: string };
      } | null;

      // If explicit checkout.url is not on the approved domain list yet, retry using Paddle account Default Payment Link
      if (
        firstErr?.error?.code &&
        firstErr.error.code !== 'transaction_default_checkout_url_not_set'
      ) {
        const retryRes = await createLiveTransaction(false);
        if (retryRes.ok) {
          paddleRes = retryRes;
        }
      }
    }

    if (!paddleRes.ok) {
      const errPayload = (await paddleRes.json().catch(() => null)) as {
        error?: { code?: string; detail?: string };
      } | null;
      const errCode = errPayload?.error?.code || 'paddle_live_error';
      const errDetail =
        errPayload?.error?.detail ||
        `Paddle Live API returned HTTP ${paddleRes.status} (${errCode}).`;

      res.status(502).json({
        error: 'PADDLE_LIVE_CHECKOUT_FAILED',
        code: errCode,
        message: errDetail,
        suggestedCheckoutUrl: checkoutUrl,
        environment: 'production',
        liveMode: true,
      });
      return;
    }

    const paddleJson = (await paddleRes.json()) as {
      data?: { id?: string; checkout?: { url?: string } };
    };
    const transactionId = paddleJson?.data?.id;
    if (!transactionId) {
      res.status(502).json({
        error: 'PADDLE_LIVE_CHECKOUT_FAILED',
        message: 'Paddle Live API did not return a transaction ID.',
      });
      return;
    }

    res.json({
      sessionId: `cs_paddle_live_${crypto.randomUUID().slice(0, 12)}`,
      provider: 'paddle',
      environment: 'production',
      liveMode: true,
      plan,
      priceId,
      transactionId,
      canOpenPaddleOverlay: true,
      suggestedCheckoutUrl: paddleJson?.data?.checkout?.url || checkoutUrl,
      amountCents,
    });
  } catch (err) {
    res.status(502).json({
      error: 'PADDLE_LIVE_UNREACHABLE',
      message:
        err instanceof Error
          ? err.message
          : 'Unable to reach Paddle Live Billing API (api.paddle.com).',
    });
  }
});

interface PaddleTransactionResponse {
  data?: {
    id?: string;
    status?: string;
    subscription_id?: string | null;
    custom_data?: { userId?: string; user_id?: string; plan?: string };
    details?: { totals?: { total?: string | number } };
    items?: Array<{ price?: { id?: string } }>;
  };
}

interface PaddleSubscriptionResponse {
  data?: {
    id?: string;
    status?: string;
    custom_data?: { userId?: string; user_id?: string; plan?: string };
    items?: Array<{ price?: { id?: string } }>;
  };
}

/**
 * Verifies a completed LIVE Paddle Checkout directly against https://api.paddle.com
 * before unlocking Pro or crediting Token Pack balance in SQLite.
 */
billingRouter.post('/verify-checkout', async (req, res) => {
  const userId = resolveUserId(req);
  const { transactionId, subscriptionId, paddleTokenId } = req.body as {
    transactionId?: string;
    subscriptionId?: string;
    paddleTokenId?: string;
  };

  const candidateTxId = (transactionId || '').trim();
  const candidateSubId = (subscriptionId || '').trim();
  const fallbackId = (paddleTokenId || '').trim();

  const targetId =
    (candidateTxId.startsWith('txn_') && VALID_PADDLE_LIVE_ID_RE.test(candidateTxId)
      ? candidateTxId
      : '') ||
    (candidateSubId.startsWith('sub_') && VALID_PADDLE_LIVE_ID_RE.test(candidateSubId)
      ? candidateSubId
      : '') ||
    (VALID_PADDLE_LIVE_ID_RE.test(fallbackId) && !/sandbox/i.test(fallbackId)
      ? fallbackId
      : '');

  if (!targetId) {
    res.status(402).json({
      error: 'PAYMENT_VERIFICATION_REQUIRED',
      code: 'PAYMENT_VERIFICATION_REQUIRED',
      requiredPlan: 'pro',
      message: 'A real Paddle Live transaction or subscription ID is required to activate access.',
      upgradeRequired: true,
    });
    return;
  }

  const cfg = getLivePaddleConfig();
  if (!cfg.apiKey) {
    res.status(503).json({
      error: 'LIVE_BILLING_NOT_CONFIGURED',
      code: 'LIVE_BILLING_NOT_CONFIGURED',
      message: 'Server cannot verify live payment because PADDLE_API_KEY (pdl_live_...) is not configured.',
      missingConfig: cfg.missingConfig,
    });
    return;
  }

  try {
    const isTxn = targetId.startsWith('txn_');
    const endpoint = isTxn
      ? `${PADDLE_LIVE_API_BASE}/transactions/${encodeURIComponent(targetId)}`
      : `${PADDLE_LIVE_API_BASE}/subscriptions/${encodeURIComponent(targetId)}`;

    const paddleRes = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    if (!paddleRes.ok) {
      res.status(402).json({
        error: 'PAYMENT_NOT_VERIFIED',
        code: 'PAYMENT_NOT_VERIFIED',
        message: 'Could not verify this payment with Paddle Live API. Please wait a moment or contact support.',
        upgradeRequired: true,
      });
      return;
    }

    if (isTxn) {
      const body = (await paddleRes.json()) as PaddleTransactionResponse;
      const txn = body?.data;
      const status = String(txn?.status || '').toLowerCase();
      if (!txn || !['completed', 'paid', 'billed'].includes(status)) {
        res.status(402).json({
          error: 'PAYMENT_NOT_COMPLETED',
          code: 'PAYMENT_NOT_COMPLETED',
          message: `Transaction ${targetId} is currently "${status || 'pending'}" and not yet paid.`,
          upgradeRequired: true,
        });
        return;
      }

      const itemPriceIds = (txn.items || [])
        .map((i) => i.price?.id)
        .filter((id): id is string => Boolean(id));

      const matchedPro = Boolean(cfg.proPriceId && itemPriceIds.includes(cfg.proPriceId));
      const matchedTokenPack = Boolean(
        cfg.tokenPackPriceId && itemPriceIds.includes(cfg.tokenPackPriceId)
      );

      if (!matchedPro && !matchedTokenPack) {
        res.status(402).json({
          error: 'UNRECOGNIZED_PRICE_ID',
          code: 'UNRECOGNIZED_PRICE_ID',
          message: 'Verified Paddle transaction does not match any configured DocuCleanse Live Price ID.',
          upgradeRequired: true,
        });
        return;
      }

      const verifiedTier: 'pro' | 'token_pack' = matchedPro ? 'pro' : 'token_pack';
      const rawTotal = txn.details?.totals?.total;
      const amountCents =
        rawTotal !== undefined && rawTotal !== null && !Number.isNaN(Number(rawTotal))
          ? Number(rawTotal)
          : verifiedTier === 'pro'
          ? 2900
          : 500;

      const resolvedUser = txn.custom_data?.userId || txn.custom_data?.user_id || userId;
      const { quota } = applyBillingUpgrade({
        userId: resolvedUser,
        provider: 'paddle',
        eventType: verifiedTier === 'pro' ? 'subscription.activated' : 'transaction.completed',
        tier: verifiedTier,
        tokensToAdd: verifiedTier === 'token_pack' ? 15 : 0,
        amountCents,
        externalEventId: `live_txn_${targetId}`,
        payload: {
          mode: 'live_verified_api',
          paddleId: targetId,
          subscriptionId: txn.subscription_id || null,
          status,
          verifiedAt: new Date().toISOString(),
        },
      });

      res.json({
        ok: true,
        verified: true,
        message:
          verifiedTier === 'pro'
            ? 'Payment verified via Paddle Live! DocuCleanse Pro ($29/mo) is now active.'
            : 'Payment verified via Paddle Live! 15 Pro file clean tokens have been added.',
        quota,
      });
      return;
    }

    // Subscription verification path
    const subBody = (await paddleRes.json()) as PaddleSubscriptionResponse;
    const sub = subBody?.data;
    const status = String(sub?.status || '').toLowerCase();
    if (!sub || !['active', 'trialing'].includes(status)) {
      res.status(402).json({
        error: 'SUBSCRIPTION_NOT_ACTIVE',
        code: 'SUBSCRIPTION_NOT_ACTIVE',
        message: `Subscription ${targetId} is currently "${status || 'inactive'}".`,
        upgradeRequired: true,
      });
      return;
    }

    const itemPriceIds = (sub.items || [])
      .map((i) => i.price?.id)
      .filter((id): id is string => Boolean(id));

    if (cfg.proPriceId && !itemPriceIds.includes(cfg.proPriceId)) {
      res.status(402).json({
        error: 'UNRECOGNIZED_PRICE_ID',
        code: 'UNRECOGNIZED_PRICE_ID',
        message: 'Verified Paddle subscription does not match the configured DocuCleanse Pro Price ID.',
        upgradeRequired: true,
      });
      return;
    }

    const resolvedUser = sub.custom_data?.userId || sub.custom_data?.user_id || userId;
    const { quota } = applyBillingUpgrade({
      userId: resolvedUser,
      provider: 'paddle',
      eventType: 'subscription.activated',
      tier: 'pro',
      tokensToAdd: 0,
      amountCents: 2900,
      externalEventId: `live_sub_${targetId}`,
      payload: {
        mode: 'live_verified_api',
        paddleId: targetId,
        status,
        verifiedAt: new Date().toISOString(),
      },
    });

    res.json({
      ok: true,
      verified: true,
      message: 'Subscription verified via Paddle Live! DocuCleanse Pro ($29/mo) is now active.',
      quota,
    });
  } catch (err) {
    res.status(502).json({
      error: 'PADDLE_VERIFICATION_ERROR',
      message:
        err instanceof Error
          ? err.message
          : 'Failed to verify payment with Paddle Live API.',
    });
  }
});

/**
 * Legacy sandbox-complete endpoint disabled in Live Mode so unverified upgrades are impossible.
 */
billingRouter.post('/sandbox-complete', (_req, res) => {
  res.status(402).json({
    error: 'SANDBOX_MODE_DISABLED',
    code: 'SANDBOX_MODE_DISABLED',
    message:
      'Sandbox bypass is disabled in Live Production Mode. Complete payment through Paddle Live Checkout.',
    upgradeRequired: true,
  });
});

/**
 * Paddle Billing LIVE Webhook Handler
 * Receives express.raw({ type: 'application/json' }) from server.ts.
 * STRICT FAIL-CLOSED: Requires configured PADDLE_WEBHOOK_SECRET & valid HMAC SHA-256 signature.
 */
function handlePaddleWebhook(req: express.Request, res: express.Response): void {
  if (!Buffer.isBuffer(req.body) && typeof req.body !== 'string') {
    res.status(400).json({
      error: 'RAW_BODY_REQUIRED',
      message: 'Webhook signature verification requires the raw JSON request body.',
    });
    return;
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;

  const cfg = getLivePaddleConfig();
  if (!cfg.webhookSecret) {
    res.status(503).json({
      error: 'PADDLE_WEBHOOK_SECRET_NOT_CONFIGURED',
      message: 'Live Paddle webhook secret (PADDLE_WEBHOOK_SECRET) is not configured on the server.',
    });
    return;
  }

  const signatureHeader = req.header('paddle-signature');
  if (!verifyPaddleSignature(rawBody, signatureHeader, cfg.webhookSecret)) {
    res.status(401).json({ error: 'Invalid Paddle-Signature HMAC SHA-256 verification.' });
    return;
  }

  let event: {
    event_id?: string;
    event_type?: string;
    data?: {
      id?: string;
      status?: string;
      custom_data?: {
        userId?: string;
        user_id?: string;
        plan?: string;
        tier?: string;
        tokensToAdd?: number;
      };
      details?: { totals?: { total?: string | number } };
      items?: Array<{ price?: { id?: string } }>;
    };
  };

  try {
    event = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    res.status(400).json({ error: 'Malformed JSON body in Paddle webhook.' });
    return;
  }

  const eventType = event?.event_type || '';
  const custom = event?.data?.custom_data;
  const userId = custom?.userId || custom?.user_id || resolveUserId(req);

  const itemPriceIds = (event?.data?.items || [])
    .map((item) => item.price?.id)
    .filter((id): id is string => Boolean(id));

  const matchedProPrice = Boolean(cfg.proPriceId && itemPriceIds.includes(cfg.proPriceId));
  const matchedTokenPackPrice = Boolean(
    cfg.tokenPackPriceId && itemPriceIds.includes(cfg.tokenPackPriceId)
  );
  const requestedPlan = custom?.plan || custom?.tier;

  // Authoritatively prefer configured Paddle Price IDs over client-provided custom_data
  let resolvedTransactionTier: 'pro' | 'token_pack' | null = null;
  if (matchedTokenPackPrice) {
    resolvedTransactionTier = 'token_pack';
  } else if (matchedProPrice) {
    resolvedTransactionTier = 'pro';
  } else if (!cfg.proPriceId && !cfg.tokenPackPriceId) {
    resolvedTransactionTier = requestedPlan === 'token_pack' ? 'token_pack' : 'pro';
  } else if (itemPriceIds.length === 0) {
    resolvedTransactionTier = requestedPlan === 'token_pack' ? 'token_pack' : 'pro';
  }

  const isTokenPack = resolvedTransactionTier === 'token_pack';

  const rawTotal = event?.data?.details?.totals?.total;
  const parsedTotal =
    rawTotal !== undefined && rawTotal !== null && !Number.isNaN(Number(rawTotal))
      ? Number(rawTotal)
      : isTokenPack
      ? 500
      : 2900;

  const externalEventId =
    event?.event_id || (event?.data?.id ? `wh_${eventType}_${event.data.id}` : undefined);

  if (
    eventType === 'subscription.created' ||
    eventType === 'subscription.activated' ||
    (eventType === 'subscription.updated' &&
      ['active', 'trialing'].includes(String(event?.data?.status || '').toLowerCase()))
  ) {
    if (cfg.proPriceId && itemPriceIds.length > 0 && !matchedProPrice) {
      recordBillingAuditEvent({
        userId,
        provider: 'paddle',
        eventType,
        planGranted: 'audit_only_unmatched_price',
        amountCents: 0,
        payload: { ...event, mode: 'live_verified_webhook' },
      });
      res.json({ received: true, provider: 'paddle', ignored: true, reason: 'unmatched_price_id' });
      return;
    }

    const { quota, alreadyProcessed } = applyBillingUpgrade({
      userId,
      provider: 'paddle',
      eventType,
      tier: 'pro',
      amountCents: parsedTotal,
      externalEventId,
      payload: { ...event, mode: 'live_verified_webhook' },
    });
    res.json({
      received: true,
      provider: 'paddle',
      processedEvent: eventType,
      alreadyProcessed,
      quota,
    });
    return;
  }

  if (eventType === 'transaction.completed' || eventType === 'transaction.paid') {
    if (!resolvedTransactionTier) {
      recordBillingAuditEvent({
        userId,
        provider: 'paddle',
        eventType,
        planGranted: 'audit_only_unmatched_price',
        amountCents: 0,
        payload: { ...event, mode: 'live_verified_webhook' },
      });
      res.json({ received: true, provider: 'paddle', ignored: true, reason: 'unmatched_price_id' });
      return;
    }

    const { quota, alreadyProcessed } = applyBillingUpgrade({
      userId,
      provider: 'paddle',
      eventType,
      tier: resolvedTransactionTier,
      tokensToAdd: resolvedTransactionTier === 'token_pack' ? 15 : 0,
      amountCents: parsedTotal,
      externalEventId: event?.data?.id ? `live_txn_${event.data.id}` : externalEventId,
      payload: { ...event, mode: 'live_verified_webhook' },
    });
    res.json({
      received: true,
      provider: 'paddle',
      processedEvent: eventType,
      alreadyProcessed,
      quota,
    });
    return;
  }

  if (
    eventType === 'subscription.canceled' ||
    (eventType === 'subscription.updated' &&
      ['canceled', 'paused'].includes(String(event?.data?.status || '').toLowerCase()))
  ) {
    const quota = applySubscriptionCanceled({
      userId,
      provider: 'paddle',
      eventType,
      payload: { ...event, mode: 'live_verified_webhook' },
    });
    res.json({ received: true, provider: 'paddle', processedEvent: eventType, quota });
    return;
  }

  recordBillingAuditEvent({
    userId,
    provider: 'paddle',
    eventType: eventType || 'unknown',
    planGranted: 'audit_only',
    amountCents: 0,
    payload: { ...event, mode: 'live_verified_webhook' },
  });

  res.json({ received: true, provider: 'paddle', ignored: true, eventType });
}

billingRouter.post('/webhook', handlePaddleWebhook);
billingRouter.post('/webhook/paddle', handlePaddleWebhook);

/**
 * Stripe Webhook endpoint (fail closed unless STRIPE_WEBHOOK_SECRET is configured)
 */
billingRouter.post('/webhook/stripe', (_req, res) => {
  res.status(503).json({
    error: 'STRIPE_NOT_ENABLED',
    message: 'DocuCleanse Live Production Billing is configured for Paddle Billing.',
  });
});

/**
 * Billing event audit log + live account status
 */
billingRouter.get('/status', (req, res) => {
  const { userId, quota } = resolveAuthoritativeQuota(req);
  const events = db
    .prepare(
      `SELECT id, provider, event_type, plan_granted, amount_cents, created_at
       FROM billing_events WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
    )
    .all(userId);

  res.json({ quota, events, liveMode: true });
});

/**
 * Free-tier quota simulation helper (never alters an active Live Pro subscription)
 */
billingRouter.post('/demo-state', (req, res) => {
  const { userId, quota: currentQuota, isVerifiedPro } = resolveAuthoritativeQuota(req);
  if (isVerifiedPro) {
    res.status(409).json({
      error: 'ACTIVE_LIVE_SUBSCRIPTION',
      message: 'Active Live Pro subscriptions cannot be modified by Free-tier quota controls.',
      quota: currentQuota,
    });
    return;
  }

  const { mode } = req.body as { mode: 'reset_free' | 'exhaust_free' };
  if (mode === 'exhaust_free') {
    const quota = exhaustFreeQuotaForTesting(userId);
    res.json({ ok: true, quota });
    return;
  }

  const quota = resetAccountToFreeForTesting(userId);
  res.json({ ok: true, quota });
});
