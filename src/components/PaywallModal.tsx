import { useCallback, useEffect, useRef, useState } from 'react';
import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import { Check, Crown, Loader2, Lock, ShieldCheck, X } from 'lucide-react';
import {
  completeSandboxCheckout,
  DEMO_USER_ID,
  saveVerifiedPaddleSubscriptionToken,
} from '../services/api';
import type { PaywallContext, QuotaSnapshot } from '../types';
import { CheckoutView } from './CheckoutView';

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

const PADDLE_ENV: 'sandbox' | 'production' =
  (RAW_PADDLE_ENV === 'live' || RAW_PADDLE_ENV === 'production') &&
  PADDLE_CLIENT_TOKEN.startsWith('live_')
    ? 'production'
    : 'sandbox';

const BASIC_FEATURES = [
  '10 rows inspection',
  'Basic formula review',
  'Standard CSV export',
] as const;

const PRO_FEATURES = [
  'Unlimited file cleans & row limits',
  'Instant auto-repair for #DIV/0!, #REF!, and broken formulas',
  'Multi-sheet Excel (.xlsx) & Executive Dashboard',
  'Certified Pre-Audit Processing Report (PDF) with SHA-256 integrity seal',
  'Ephemeral RAM Execution (Zero data retention on disk)',
] as const;

export function PaywallModal({
  context,
  quota,
  onClose,
  onUpgradeComplete,
}: PaywallModalProps) {
  const [paddle, setPaddle] = useState<Paddle | null>(null);
  const [activeCheckoutPlan, setActiveCheckoutPlan] = useState<'pro' | 'token_pack' | null>(null);
  const [checkoutLoaded, setCheckoutLoaded] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [bypassSubmitting, setBypassSubmitting] = useState(false);

  const activePlanRef = useRef<'pro' | 'token_pack'>('pro');
  const paddleRef = useRef<Paddle | null>(paddle);
  paddleRef.current = paddle;

  const completeCheckoutSync = useCallback(
    async (plan: 'pro' | 'token_pack', verifiedPaddleTokenId?: string) => {
      const tokenId = (verifiedPaddleTokenId || '').trim();
      if (!/^(sub_|txn_)[a-zA-Z0-9_-]{8,}$/.test(tokenId)) {
        return;
      }
      saveVerifiedPaddleSubscriptionToken(tokenId);
      const data = await completeSandboxCheckout({
        plan,
        provider: 'paddle',
        paddleTokenId: tokenId,
      });
      setActiveCheckoutPlan(null);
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

          if (eventName === 'checkout.loaded') {
            setCheckoutLoaded(true);
            setCheckoutError(null);
            return;
          }

          if (eventName === 'checkout.completed') {
            const eventData = event.data as
              | {
                  id?: string;
                  transaction_id?: string;
                  subscription_id?: string;
                  custom_data?: { plan?: 'pro' | 'token_pack' };
                }
              | undefined;
            const completedPlan = eventData?.custom_data?.plan || activePlanRef.current;
            const paddleVerifiedId =
              eventData?.subscription_id || eventData?.transaction_id || eventData?.id;

            void completeCheckoutSync(completedPlan, paddleVerifiedId).catch(() => {
              setCheckoutError('Payment succeeded but account sync timed out. Try Sandbox Mock activation.');
            });
            return;
          }

          if (eventName === 'checkout.closed') {
            return;
          }

          const rawEvent = event as unknown as Record<string, unknown>;
          if (
            eventName === 'checkout.error' ||
            eventName === 'checkout.failed' ||
            eventName === 'checkout.payment.error' ||
            eventName.includes('error') ||
            Boolean(rawEvent.error) ||
            Boolean(event.code)
          ) {
            setCheckoutError(
              'Paddle sandbox checkout reported an environment error. You can use Sandbox Mock activation below.'
            );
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
    if (!context.open) {
      setActiveCheckoutPlan(null);
      setCheckoutLoaded(false);
      setCheckoutError(null);
      return;
    }
    if (!paddle) {
      void ensurePaddleInstance();
    }
  }, [context.open, paddle, ensurePaddleInstance]);

  useEffect(() => {
    if (!context.open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        try {
          paddleRef.current?.Checkout.close();
        } catch {
          // Ignore close errors
        }
        setActiveCheckoutPlan(null);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [context.open, onClose]);

  if (!context.open) return null;

  const handleLaunchCheckout = (plan: 'pro' | 'token_pack') => {
    activePlanRef.current = plan;
    setCheckoutLoaded(false);
    setCheckoutError(null);
    setActiveCheckoutPlan(plan);
  };

  const handleSandboxMockUpgrade = async (plan: 'pro' | 'token_pack' = 'pro') => {
    setBypassSubmitting(true);
    try {
      const mockTokenId =
        plan === 'pro' ? `sub_sandbox_${Date.now()}` : `txn_sandbox_${Date.now()}`;
      await completeCheckoutSync(plan, mockTokenId);
    } finally {
      setBypassSubmitting(false);
    }
  };

  const handleCloseAll = () => {
    try {
      paddleRef.current?.Checkout.close();
    } catch {
      // Ignore close errors
    }
    setActiveCheckoutPlan(null);
    onClose();
  };

  // Executive Light Dual-Pane Inline Checkout Page
  if (activeCheckoutPlan) {
    const selectedPriceId =
      activeCheckoutPlan === 'pro' ? PADDLE_PRO_PRICE_ID : PADDLE_TOKEN_PACK_PRICE_ID;

    return (
      <CheckoutView
        plan={activeCheckoutPlan}
        priceId={selectedPriceId}
        userId={quota?.userId || DEMO_USER_ID}
        isSandbox={PADDLE_ENV === 'sandbox'}
        checkoutLoaded={checkoutLoaded}
        checkoutError={checkoutError}
        ensurePaddleInstance={ensurePaddleInstance}
        onSwitchPlan={(nextPlan) => handleLaunchCheckout(nextPlan)}
        onBackToWorkspace={handleCloseAll}
        onSandboxMockUpgrade={(p) => handleSandboxMockUpgrade(p)}
        bypassSubmitting={bypassSubmitting}
      />
    );
  }

  // Executive Light Membership Plans Modal with Luxury Violet/Gold Prestige Accents
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-md p-4 docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="membership-plans-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseAll();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-8 sm:p-10 shadow-2xl text-slate-900">
        {/* Prominent Close Button */}
        <button
          type="button"
          onClick={handleCloseAll}
          aria-label="Close membership plans modal"
          className="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Header */}
        <div className="pr-10">
          <h2
            id="membership-plans-title"
            className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900"
          >
            Membership plans
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Choose the plan that fits your reconciliation workflow. Zero risk, 100% encrypted.
          </p>

          {/* Institutional SSL & PCI-DSS Security Banner */}
          <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs font-semibold text-emerald-900">
            <span>
              🔒 Bank-Grade 256-Bit SSL Encryption | Powered by Paddle (PCI-DSS Level 1 Certified Merchant of Record)
            </span>
          </div>

          {context.reason && (
            <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
              {context.reason}
            </p>
          )}
        </div>

        {/* Two-Card Side-by-Side Grid */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* Left Card: Basic (Current / Free tier) */}
          <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-6 sm:p-7">
            <div>
              <h3 className="text-xl font-bold text-slate-900">Basic</h3>
              <p className="mt-1 text-sm text-slate-600">
                Essentials for inspecting small spreadsheets
              </p>
            </div>

            <div className="mt-6 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                $0
              </span>
              <span className="text-sm font-medium text-slate-500">/ month</span>
            </div>

            <div className="mt-6">
              <button
                type="button"
                disabled
                className="w-full rounded-full bg-slate-100 py-3 px-6 text-sm font-semibold text-slate-500 cursor-default"
              >
                Current plan
              </button>
            </div>

            <ul className="mt-7 space-y-3.5 text-sm text-slate-600">
              {BASIC_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" strokeWidth={2.25} />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Card: Pro (Highlighted Tier with Luxury Violet/Gold POPULAR Tag) */}
          <div className="relative flex flex-col rounded-2xl border-2 border-violet-900/20 ring-1 ring-amber-400/25 bg-white p-6 sm:p-7 shadow-md shadow-violet-950/5">
            {/* Top-Right Luxury Violet/Gold POPULAR Badge */}
            <span className="absolute right-5 top-5 inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300 shadow-xs">
              <Crown className="h-3 w-3 text-amber-300 shrink-0" />
              <span>POPULAR</span>
            </span>

            <div className="pr-24">
              <h3 className="text-xl font-bold text-slate-900">Pro</h3>
              <p className="mt-1 text-sm text-slate-600">
                Automated formula repair, high-volume files &amp; board analytics
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-baseline gap-2">
              <span className="text-lg font-medium text-slate-400 line-through tabular-nums">
                $50.00
              </span>
              <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                $40.00
              </span>
              <span className="text-sm font-medium text-slate-500">/ month</span>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={bypassSubmitting}
                onClick={() => handleLaunchCheckout('pro')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 hover:from-violet-800 hover:to-indigo-900 py-3.5 px-6 text-sm font-bold text-amber-300 shadow-md shadow-violet-950/15 transition-all disabled:opacity-60 cursor-pointer"
              >
                <Lock className="h-4 w-4 shrink-0" />
                <span>Upgrade Securely</span>
              </button>

              <p className="text-center text-[11px] font-medium text-emerald-700 leading-relaxed">
                ✓ 14-Day Money-Back Guarantee &nbsp;•&nbsp; ✓ Cancel Anytime &nbsp;•&nbsp; ✓ Instant Digital Invoice
              </p>
            </div>

            <ul className="mt-6 space-y-3 text-sm text-slate-700">
              {PRO_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                    strokeWidth={2.75}
                  />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            {/* Secondary Pay-Per-Use Pack Link */}
            <div className="mt-6 border-t border-slate-200 pt-4 text-center">
              <button
                type="button"
                disabled={bypassSubmitting}
                onClick={() => handleLaunchCheckout('token_pack')}
                className="text-xs font-semibold text-[#2563EB] hover:text-blue-800 underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
              >
                Need casual usage? Get 15 file cleans for $5 (Pay-Per-Use Pack)
              </button>
            </div>
          </div>
        </div>

        {/* Dedicated Anti-Scam Security Trust Box */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1.5 text-xs leading-relaxed text-slate-600">
              <p className="text-slate-700">
                Your card security is our top priority. We never store or handle your credit card numbers. All payments are processed directly through Paddle&apos;s PCI-DSS Level 1 compliant infrastructure with 3D Secure two-factor authentication.
              </p>
              <p className="font-semibold text-slate-500">
                Supports Visa, Mastercard, American Express, Apple Pay, and PayPal.
              </p>
            </div>
          </div>
        </div>

        {/* Discreet Sandbox Footer */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
          <span>
            Sandbox mode active • Test payments with card{' '}
            <span className="font-mono text-slate-700">4242 4242 4242 4242</span>
          </span>
          <button
            type="button"
            disabled={bypassSubmitting}
            onClick={() => void handleSandboxMockUpgrade('pro')}
            className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-slate-900 underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {bypassSubmitting && <Loader2 className="h-3 w-3 animate-spin" />}
            <span>
              {bypassSubmitting ? 'Activating Pro...' : 'Test / Bypass Upgrade (Sandbox Mock)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
