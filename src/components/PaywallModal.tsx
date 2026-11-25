import { useCallback, useEffect, useRef, useState } from 'react';
import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import {
  Building2,
  Check,
  Copy,
  CreditCard,
  FlaskConical,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  completeSandboxCheckout,
  DEMO_USER_ID,
  saveVerifiedPaddleSubscriptionToken,
} from '../services/api';
import type { PaywallContext, QuotaSnapshot } from '../types';

interface PaywallModalProps {
  context: PaywallContext;
  quota: QuotaSnapshot | null;
  onClose: () => void;
  onUpgradeComplete: (quota: QuotaSnapshot, message: string) => void;
}

const ACTIVE_PADDLE_SANDBOX_CLIENT_TOKEN = 'test_0d6f8b9784eae85b08c55750a2c';
const ACTIVE_PADDLE_PRO_PRICE_ID = 'pri_01m7r5t4g1487ktfj68gzrs431';
const ACTIVE_PADDLE_TOKEN_PACK_PRICE_ID = 'pri_01m7s0y3v873p7gxwr0v1ggc6c';

function resolveValidPaddleClientToken(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  if (trimmed && /^(test_|live_)[a-zA-Z0-9]{20,}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function resolveValidPaddlePriceId(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim();
  // Real Paddle Billing price IDs follow ULID format: pri_ + 26 lowercase alphanumeric chars
  if (trimmed && /^pri_[a-z0-9]{20,}$/.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

const PADDLE_CLIENT_TOKEN = resolveValidPaddleClientToken(
  import.meta.env.VITE_PADDLE_CLIENT_TOKEN as string | undefined,
  ACTIVE_PADDLE_SANDBOX_CLIENT_TOKEN
);

const PADDLE_PRO_PRICE_ID = resolveValidPaddlePriceId(
  import.meta.env.VITE_PADDLE_PRO_PRICE_ID as string | undefined,
  ACTIVE_PADDLE_PRO_PRICE_ID
);
const PADDLE_TOKEN_PACK_PRICE_ID = resolveValidPaddlePriceId(
  import.meta.env.VITE_PADDLE_TOKEN_PACK_PRICE_ID as string | undefined,
  ACTIVE_PADDLE_TOKEN_PACK_PRICE_ID
);

const RAW_PADDLE_ENV =
  ((import.meta.env.VITE_PADDLE_ENV as 'sandbox' | 'live' | 'production' | undefined) ||
    'sandbox');

// @paddle/paddle-js maps 'live' -> 'production'; defaults cleanly to 'sandbox'
const PADDLE_ENV: 'sandbox' | 'production' =
  (RAW_PADDLE_ENV === 'live' || RAW_PADDLE_ENV === 'production') &&
  PADDLE_CLIENT_TOKEN.startsWith('live_')
    ? 'production'
    : 'sandbox';

export function PaywallModal({
  context,
  quota,
  onClose,
  onUpgradeComplete,
}: PaywallModalProps) {
  const [selectedPlan, setSelectedPlan] = useState<'pro' | 'token_pack'>('pro');
  const [paddle, setPaddle] = useState<Paddle | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [bypassSubmitting, setBypassSubmitting] = useState(false);
  const [highlightSandboxMock, setHighlightSandboxMock] = useState(false);
  const [copiedPilotEmail, setCopiedPilotEmail] = useState(false);

  const handleCopyPilotEmail = async () => {
    try {
      await navigator.clipboard.writeText('ru2275353@gmail.com');
      setCopiedPilotEmail(true);
      window.setTimeout(() => setCopiedPilotEmail(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const selectedPlanRef = useRef<'pro' | 'token_pack'>(selectedPlan);
  selectedPlanRef.current = selectedPlan;
  const paddleRef = useRef<Paddle | null>(paddle);
  paddleRef.current = paddle;

  const completeCheckoutSync = useCallback(
    async (plan: 'pro' | 'token_pack', verifiedPaddleTokenId?: string) => {
      const tokenId = (verifiedPaddleTokenId || '').trim();
      if (!/^(sub_|txn_)[a-zA-Z0-9_-]{8,}$/.test(tokenId)) {
        setSubmitting(false);
        return;
      }
      saveVerifiedPaddleSubscriptionToken(tokenId);
      const data = await completeSandboxCheckout({
        plan,
        provider: 'paddle',
        paddleTokenId: tokenId,
      });
      onUpgradeComplete(data.quota, data.message || 'Plan upgraded successfully.');
      onClose();
    },
    [onUpgradeComplete, onClose]
  );

  const ensurePaddleInstance = useCallback(async (): Promise<Paddle | null> => {
    if (paddleRef.current) return paddleRef.current;

    try {
      const instance = await initializePaddle({
        environment: PADDLE_ENV,
        token: PADDLE_CLIENT_TOKEN,
        eventCallback: (event) => {
          const eventName = String(event.name || '');

          if (eventName === 'checkout.completed') {
            const eventData = event.data as
              | {
                  id?: string;
                  transaction_id?: string;
                  subscription_id?: string;
                  custom_data?: { plan?: 'pro' | 'token_pack' };
                }
              | undefined;
            const completedPlan =
              eventData?.custom_data?.plan || selectedPlanRef.current;
            const paddleVerifiedId =
              eventData?.subscription_id || eventData?.transaction_id || eventData?.id;

            void completeCheckoutSync(completedPlan, paddleVerifiedId).catch(() => {
              setSubmitting(false);
              setHighlightSandboxMock(true);
            });
            return;
          }

          if (eventName === 'checkout.closed') {
            setSubmitting(false);
            return;
          }

          const rawEvent = event as unknown as Record<string, unknown>;
          const nestedError = rawEvent.error;

          if (
            eventName === 'checkout.error' ||
            eventName === 'checkout.failed' ||
            eventName === 'checkout.payment.error' ||
            eventName.includes('error') ||
            Boolean(nestedError) ||
            Boolean(event.code)
          ) {
            try {
              paddleRef.current?.Checkout.close();
            } catch {
              // Ignore close errors if overlay already closed
            }
            setSubmitting(false);
            setHighlightSandboxMock(true);
          }
        },
      });

      if (instance) {
        paddleRef.current = instance;
        setPaddle(instance);
        return instance;
      }
      return null;
    } catch {
      return null;
    }
  }, [completeCheckoutSync]);

  useEffect(() => {
    setHighlightSandboxMock(false);
  }, [context.open, selectedPlan]);

  useEffect(() => {
    if (!context.open || paddle) {
      return;
    }
    void ensurePaddleInstance();
  }, [context.open, paddle, ensurePaddleInstance]);

  if (!context.open) return null;

  const handleCheckout = async () => {
    setSubmitting(true);
    setHighlightSandboxMock(false);
    try {
      const userId = quota?.userId || DEMO_USER_ID;
      const priceId =
        selectedPlan === 'pro' ? PADDLE_PRO_PRICE_ID : PADDLE_TOKEN_PACK_PRICE_ID;

      const paddleInstance = await ensurePaddleInstance();
      if (!paddleInstance) {
        setHighlightSandboxMock(true);
        return;
      }

      const theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
      try {
        paddleInstance.Checkout.open({
          items: [{ priceId, quantity: 1 }],
          customData: {
            userId,
            plan: selectedPlan,
          },
          settings: {
            displayMode: 'overlay',
            variant: 'one-page',
            theme,
          },
        });
      } catch {
        setHighlightSandboxMock(true);
      }
    } catch {
      setHighlightSandboxMock(true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSandboxMockUpgrade = async () => {
    setBypassSubmitting(true);
    try {
      const mockTokenId =
        selectedPlan === 'pro'
          ? `sub_sandbox_${Date.now()}`
          : `txn_sandbox_${Date.now()}`;
      await completeCheckoutSync(selectedPlan, mockTokenId);
    } finally {
      setBypassSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="paywall-title"
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Streamlined Production Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-6 py-5">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 dark:border-blue-900/70 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
              <Lock className="h-5 w-5" />
            </div>
            <div className="space-y-1 min-w-0">
              <h2
                id="paywall-title"
                className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                DocuCleanse Pro — Unlock Unlimited Exports
              </h2>
              {context.reason && (
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {context.reason}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 shrink-0"
            aria-label="Close upgrade modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Plan Options */}
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Pro Monthly */}
            <button
              type="button"
              onClick={() => setSelectedPlan('pro')}
              className={`text-left rounded-xl border p-4 transition-colors ${
                selectedPlan === 'pro'
                  ? 'border-blue-600 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Pro Subscription
                </span>
                <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  $40<span className="text-xs font-normal text-slate-500">/mo</span>
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                For agencies, bookkeepers &amp; scaling operations
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Unlimited file cleans &amp; unlimited rows</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Multi-sheet XLSX &amp; Pre-Audit Processing Report PDF</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Excel formula error &amp; schema audit log</span>
                </li>
              </ul>
            </button>

            {/* Pay-Per-Use Token Pack */}
            <button
              type="button"
              onClick={() => setSelectedPlan('token_pack')}
              className={`text-left rounded-xl border p-4 transition-colors ${
                selectedPlan === 'token_pack'
                  ? 'border-blue-600 bg-blue-50/40 dark:border-blue-500 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Pay-Per-Use Pack
                </span>
                <span className="font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  $5<span className="text-xs font-normal text-slate-500"> once</span>
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                For occasional freelancers &amp; quarterly closes
              </p>
              <ul className="mt-4 space-y-2 text-xs text-slate-700 dark:text-slate-300">
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>15 Pro-grade file clean tokens (no expiry)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Unlocks XLSX &amp; Pre-Audit Processing Report PDF</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Bypass 50-row Free tier cap</span>
                </li>
              </ul>
            </button>
          </div>

          {/* Commercial B2B Inquiry Option — 14-Day Assisted Ledger Pilot ($450) */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-4 py-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                <Building2 className="h-3.5 w-3.5" />
              </div>
              <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                Need custom institutional integration or managed reconciliation? Inquire about our{' '}
                <strong className="font-semibold text-slate-900 dark:text-slate-100">
                  14-Day Assisted Ledger Pilot ($450)
                </strong>
                .
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyPilotEmail}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                title="Copy inquiry email: ru2275353@gmail.com"
              >
                {copiedPilotEmail ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span>Email Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy Email</span>
                  </>
                )}
              </button>
              <a
                href="mailto:ru2275353@gmail.com?subject=DocuCleanse%2014-Day%20Assisted%20Ledger%20Pilot%20(%24450)"
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 px-3 py-1.5 text-[11px] font-semibold text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
              >
                <Mail className="h-3 w-3 shrink-0" />
                <span>Inquire Now</span>
              </a>
            </div>
          </div>

          {/* Footer Security Assurance & Primary Paddle Checkout Action */}
          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Secured by Paddle · Instant access · 14-day money-back guarantee</span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submitting || bypassSubmitting}
                  onClick={handleCheckout}
                  className="flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CreditCard className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {submitting
                      ? 'Opening Checkout...'
                      : selectedPlan === 'pro'
                      ? 'Upgrade to Pro ($40/mo)'
                      : 'Buy 15 Tokens ($5)'}
                  </span>
                </button>
              </div>
            </div>

            {PADDLE_ENV === 'sandbox' && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3.5 py-2 transition-colors ${
                  highlightSandboxMock
                    ? 'border-blue-500 bg-blue-50/70 dark:border-blue-500 dark:bg-blue-950/40'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60'
                }`}
              >
                <span className="text-[11px] text-slate-600 dark:text-slate-300">
                  Sandbox testing mode — instant local{' '}
                  {selectedPlan === 'pro' ? 'Pro ($40/mo)' : '15-Token Pack ($5)'} activation:
                </span>
                <button
                  type="button"
                  disabled={submitting || bypassSubmitting}
                  onClick={handleSandboxMockUpgrade}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {bypassSubmitting ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <FlaskConical className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                  )}
                  <span>
                    {bypassSubmitting
                      ? 'Activating...'
                      : 'Test / Bypass Upgrade (Sandbox Mock)'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
