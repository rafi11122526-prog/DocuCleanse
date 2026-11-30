import { useEffect, useRef, useState } from 'react';
import type { Paddle } from '@paddle/paddle-js';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Crown,
  Loader2,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { createCheckoutSession, type LiveBillingConfig } from '../services/api';

interface CheckoutViewProps {
  plan: 'pro' | 'token_pack';
  userId: string;
  billingConfig: LiveBillingConfig | null;
  checkoutLoaded: boolean;
  checkoutError: string | null;
  verifyingPayment: boolean;
  ensurePaddleInstance: () => Promise<Paddle | null>;
  onSwitchPlan: (plan: 'pro' | 'token_pack') => void;
  onBackToWorkspace: () => void;
}

const CHECKOUT_FEATURES = [
  'Unlimited row ingestion & streaming',
  'Auto-repair broken formulas (#REF!, #DIV/0!)',
  'Multi-sheet XLSX + Certified Audit PDF',
  'Multi-currency segregation (USD, EUR, GBP)',
  'Ephemeral RAM Privacy Shield (GDPR ready)',
] as const;

const PRODUCTION_BASE_URL = 'https://docucleans.com';
const PUBLIC_PADDLE_LIVE_PRO_PRICE_ID = 'pri_01m8p6f54j4ffx47m8sprx9nnb';
const PUBLIC_PADDLE_LIVE_TOKEN_PACK_PRICE_ID = 'pri_01m8p6srwrqrmwqsqv3n4tmjxw';

function cleanClientEnv(value: unknown): string {
  return String(value || '')
    .trim()
    .replace(/^['"‘’“”]+|['"‘’“”]+$/g, '')
    .trim();
}

export function CheckoutView({
  plan,
  userId,
  billingConfig,
  checkoutLoaded,
  checkoutError,
  verifyingPayment,
  ensurePaddleInstance,
  onSwitchPlan,
  onBackToWorkspace,
}: CheckoutViewProps) {
  const [initializingFrame, setInitializingFrame] = useState(true);
  const [localError, setLocalError] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);
  const paddleInstanceRef = useRef<Paddle | null>(null);

  const envProPriceId = cleanClientEnv(import.meta.env.VITE_PADDLE_PRO_PRICE_ID);
  const envTokenPackPriceId = cleanClientEnv(import.meta.env.VITE_PADDLE_TOKEN_PACK_PRICE_ID);

  const selectedPriceId =
    plan === 'pro'
      ? billingConfig?.proPriceId ||
        (/^pri_[a-zA-Z0-9]{16,}$/.test(envProPriceId)
          ? envProPriceId
          : PUBLIC_PADDLE_LIVE_PRO_PRICE_ID)
      : billingConfig?.tokenPackPriceId ||
        (/^pri_[a-zA-Z0-9]{16,}$/.test(envTokenPackPriceId)
          ? envTokenPackPriceId
          : PUBLIC_PADDLE_LIVE_TOKEN_PACK_PRICE_ID);

  const isPlanReady = Boolean(selectedPriceId);

  useEffect(() => {
    let cancelled = false;
    setLocalError(null);

    if (!isPlanReady || !selectedPriceId) {
      setInitializingFrame(false);
      return;
    }

    setInitializingFrame(true);

    const mountLiveInlineCheckout = async () => {
      try {
        // 1. When server PADDLE_API_KEY is configured, pre-create a server-verified LIVE transaction
        let serverTransactionId: string | undefined;
        if (billingConfig?.checks.apiKey.configured) {
          try {
            const session = await createCheckoutSession({ plan, provider: 'paddle' });
            if (cancelled) return;
            serverTransactionId = session.transactionId;
          } catch {
            // Fall through cleanly to direct live Paddle.js items checkout
          }
        }

        // 2. Initialize Paddle.js strictly in production environment with live client token
        const instance = await ensurePaddleInstance();
        if (cancelled) return;
        if (!instance) {
          setLocalError(
            'Unable to initialize Paddle Live Checkout SDK. Please refresh and try again.'
          );
          setInitializingFrame(false);
          return;
        }
        paddleInstanceRef.current = instance;

        const container = document.getElementById('paddle-checkout-container');
        if (container) {
          container.innerHTML = '';
        }

        const checkoutSettings = {
          displayMode: 'inline' as const,
          theme: 'light' as const,
          frameTarget: 'paddle-checkout-container',
          frameInitialHeight: 460,
          frameStyle:
            'width: 100%; min-width: 312px; background-color: transparent; border: none;',
          variant: 'one-page' as const,
          successUrl: PRODUCTION_BASE_URL,
        };

        if (serverTransactionId) {
          instance.Checkout.open({
            transactionId: serverTransactionId,
            settings: checkoutSettings,
          });
        } else {
          instance.Checkout.open({
            items: [{ priceId: selectedPriceId, quantity: 1 }],
            customData: {
              userId,
              plan,
            },
            settings: checkoutSettings,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setLocalError(
            err instanceof Error
              ? err.message
              : 'Unable to connect to Paddle Live Checkout. Verify your live Paddle account settings.'
          );
          setInitializingFrame(false);
        }
      } finally {
        if (!cancelled) {
          window.setTimeout(() => {
            if (!cancelled) setInitializingFrame(false);
          }, 1200);
        }
      }
    };

    void mountLiveInlineCheckout();

    return () => {
      cancelled = true;
      try {
        paddleInstanceRef.current?.Checkout.close();
      } catch {
        // Ignore close errors during unmount
      }
    };
  }, [billingConfig, isPlanReady, selectedPriceId, ensurePaddleInstance, plan, userId, retryCounter]);

  useEffect(() => {
    if (checkoutLoaded || checkoutError) {
      setInitializingFrame(false);
    }
  }, [checkoutLoaded, checkoutError]);

  const handleReturnToWorkspace = () => {
    try {
      paddleInstanceRef.current?.Checkout.close();
    } catch {
      // Ignore close errors
    }
    onBackToWorkspace();
  };

  const isProPlan = plan === 'pro';
  const combinedError = checkoutError || localError;

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 backdrop-blur-md min-h-screen text-slate-900 p-4 sm:p-6 lg:p-10 flex items-center justify-center docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="executive-checkout-title"
    >
      <div className="my-auto w-full max-w-5xl rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN (5 of 12): EXECUTIVE LIGHT VALUE & TRUST SIDEBAR */}
        <aside className="lg:col-span-5 flex flex-col justify-between gap-7 p-7 sm:p-9 bg-slate-50 border-b lg:border-b-0 lg:border-r border-slate-200">
          <div className="space-y-6">
            {/* Header & Live Production Badge */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="executive-checkout-title"
                  className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900"
                >
                  {isProPlan ? 'DocuCleanse Pro' : 'DocuCleanse Token Pack'}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-300 shadow-xs">
                  <Crown className="h-3 w-3 text-amber-300 shrink-0" />
                  <span>LIVE PRODUCTION</span>
                </span>
              </div>

              {/* Compact Plan Switcher */}
              <div className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSwitchPlan('pro')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    isProPlan
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Pro · $29/mo
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchPlan('token_pack')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    !isProPlan
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  15-Clean Pack · $5
                </button>
              </div>
            </div>

            {/* Price Display */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-baseline gap-2">
                {isProPlan && (
                  <span className="text-base font-medium text-slate-400 line-through tabular-nums">
                    $49.00
                  </span>
                )}
                <span className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 tabular-nums">
                  {isProPlan ? '$29.00' : '$5.00'}
                </span>
                <span className="text-sm font-medium text-slate-500">
                  {isProPlan ? '/ month' : 'one-time · 15 cleans'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-emerald-700 font-semibold">
                All taxes calculated &amp; remitted by Paddle (Merchant of Record)
              </p>
            </div>

            {/* Bold Emerald Feature Checklist */}
            <ul className="space-y-3 text-sm text-slate-700">
              {CHECKOUT_FEATURES.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                  </span>
                  <span className="leading-snug font-medium">{item}</span>
                </li>
              ))}
            </ul>

            {/* Trust & Guarantee Box */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs text-slate-700">
              <div className="flex items-center gap-2.5 font-medium">
                <span aria-hidden="true">🛡️</span>
                <span>14-Day Money-Back Guarantee</span>
              </div>
              <div className="flex items-center gap-2.5 font-medium">
                <span aria-hidden="true">🔒</span>
                <span>PCI-DSS Level 1 Certified • 256-Bit Bank Encryption</span>
              </div>
              <div className="flex items-center gap-2.5 font-medium">
                <span aria-hidden="true">⚡</span>
                <span>Instant Access &amp; Automated Digital Invoicing</span>
              </div>
            </div>
          </div>

          {/* Branded Sign-off */}
          <div className="border-t border-slate-200 pt-4 flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500">
            <span>Rafi Digital Studio • Institutional Assurance</span>
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
          </div>
        </aside>

        {/* RIGHT COLUMN (7 of 12): LIVE PADDLE PRODUCTION PAYMENT CONTAINER */}
        <section className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-white min-h-[580px]">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <button
              type="button"
              onClick={handleReturnToWorkspace}
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Workspace</span>
            </button>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700">
              <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
              <span>Paddle Live 256-Bit SSL Checkout</span>
            </div>
          </div>

          {/* Dedicated Live Inline Paddle Checkout Frame */}
          <div className="relative flex-1 py-4 flex flex-col justify-center">
            {verifyingPayment && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/95 rounded-2xl">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                </div>
                <span className="text-sm font-semibold text-slate-900">
                  Verifying Live Payment with Paddle...
                </span>
                <span className="text-xs text-slate-600">
                  Confirming transaction settlement before unlocking Pro access.
                </span>
              </div>
            )}

            {billingConfig && !isPlanReady ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-100 text-amber-700">
                    <AlertTriangle className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">
                      Connect Your Live Paddle Account to Collect Real Payments
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      DocuCleanse is locked in <strong className="text-emerald-700">Live Production Mode</strong> (sandbox bypasses are disabled). Add these secrets from your{' '}
                      <span className="font-mono font-semibold text-blue-700">vendors.paddle.com</span> Live dashboard in{' '}
                      <strong className="text-slate-900">AI Studio Settings → Secrets</strong>:
                    </p>
                  </div>
                </div>

                <ul className="space-y-2 text-xs">
                  {[
                    {
                      label: 'PADDLE_API_KEY',
                      hint: 'Live API key starting with pdl_live_',
                      ok: billingConfig.checks.apiKey.configured,
                    },
                    {
                      label: 'PADDLE_WEBHOOK_SECRET',
                      hint: 'Live webhook secret starting with ntfset_ or pdl_ntfset_',
                      ok: billingConfig.checks.webhookSecret.configured,
                    },
                    {
                      label: 'VITE_PADDLE_CLIENT_TOKEN',
                      hint: 'Live client-side token starting with live_',
                      ok: billingConfig.checks.clientToken.configured,
                    },
                    {
                      label: 'VITE_PADDLE_PRO_PRICE_ID',
                      hint: 'Live $29/mo Pro Price ID (pri_...)',
                      ok: billingConfig.checks.proPriceId.configured,
                    },
                    {
                      label: 'VITE_PADDLE_TOKEN_PACK_PRICE_ID',
                      hint: 'Live $5 Token Pack Price ID (pri_...)',
                      ok: billingConfig.checks.tokenPackPriceId.configured,
                    },
                  ].map((item) => (
                    <li
                      key={item.label}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900">{item.label}</div>
                        <div className="text-[11px] text-slate-500">{item.hint}</div>
                      </div>
                      {item.ok ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Ready
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 shrink-0">
                          Required
                        </span>
                      )}
                    </li>
                  ))}
                </ul>

                <p className="text-[11px] leading-relaxed text-slate-600">
                  Also approve your live domain in Paddle Live → Checkout → Website Approval and point your Live Webhook to{' '}
                  <span className="font-mono font-semibold text-blue-700">
                    {PRODUCTION_BASE_URL}/api/billing/webhook
                  </span>
                  .
                </p>
              </div>
            ) : (
              <>
                {initializingFrame && !checkoutLoaded && !combinedError && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-white/95 rounded-2xl">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-blue-200 bg-blue-50">
                      <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
                    </div>
                    <span className="text-xs font-semibold text-slate-700">
                      Connecting to Paddle Live PCI-DSS Level 1 Checkout...
                    </span>
                    <div className="w-full max-w-xs space-y-2 pt-1">
                      <div className="h-2.5 w-3/4 mx-auto rounded bg-slate-200 animate-pulse" />
                      <div className="h-2.5 w-1/2 mx-auto rounded bg-slate-200 animate-pulse" />
                    </div>
                  </div>
                )}

                <div
                  id="paddle-checkout-container"
                  className="paddle-checkout-container w-full min-h-[460px]"
                />

                {combinedError && (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-xs text-rose-700 space-y-3">
                    <p className="font-semibold leading-relaxed">{combinedError}</p>
                    <button
                      type="button"
                      onClick={() => setRetryCounter((n) => n + 1)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-300 bg-white hover:bg-rose-100 px-3.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Retry Live Checkout</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Bottom Live Payment Assurance Footer */}
          <div className="border-t border-slate-200 pt-4">
            <p className="text-[11px] leading-relaxed text-slate-500 text-center">
              Live payments are securely processed by Paddle (Merchant of Record) with 3D Secure verification. Your full card details never touch our servers.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
