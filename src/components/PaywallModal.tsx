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

  // Imperial Plum & Brushed Champagne Gold Membership Plans Modal
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0214]/80 backdrop-blur-md p-4 docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="membership-plans-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseAll();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-[#D9B65B]/40 bg-gradient-to-b from-[#290A3F] via-[#210733] to-[#1A0529] p-8 sm:p-10 shadow-2xl shadow-[#08010D]/80 text-[#FBF7FF]">
        {/* Prominent Close Button */}
        <button
          type="button"
          onClick={handleCloseAll}
          aria-label="Close membership plans modal"
          className="absolute right-6 top-6 flex h-9 w-9 items-center justify-center rounded-full text-[#C8B3D8] hover:bg-[#3A1356] hover:text-white transition-colors cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Header */}
        <div className="pr-10">
          <h2
            id="membership-plans-title"
            className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-white"
          >
            Membership <span className="gold-shimmer-text">plans</span>
          </h2>
          <p className="mt-1.5 text-sm text-[#D1BEE0]">
            Choose the plan that fits your reconciliation workflow. Zero risk, 100% encrypted.
          </p>

          {/* Institutional SSL & PCI-DSS Security Banner */}
          <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-300">
            <span>
              🔒 Bank-Grade 256-Bit SSL Encryption | Powered by Paddle (PCI-DSS Level 1 Certified Merchant of Record)
            </span>
          </div>

          {context.reason && (
            <p className="mt-3 rounded-lg border border-[#D9B65B]/35 bg-[#310E4A]/90 px-3 py-1.5 text-xs font-medium text-[#F4DA8C]">
              {context.reason}
            </p>
          )}
        </div>

        {/* Two-Card Side-by-Side Grid */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch">
          {/* Left Card: Basic (Current / Free tier) */}
          <div className="flex flex-col rounded-2xl border border-[#4E216B] bg-[#1C062C]/90 p-6 sm:p-7">
            <div>
              <h3 className="text-xl font-bold text-white">Basic</h3>
              <p className="mt-1 text-sm text-[#BFA9D1]">
                Essentials for inspecting small spreadsheets
              </p>
            </div>

            <div className="mt-6 flex items-baseline gap-1.5">
              <span className="text-3xl font-bold tracking-tight text-white tabular-nums">
                $0
              </span>
              <span className="text-sm font-medium text-[#A68BC0]">/ month</span>
            </div>

            <div className="mt-6">
              <button
                type="button"
                disabled
                className="w-full rounded-full border border-[#4B2069] bg-[#290B3D] py-3 px-6 text-sm font-semibold text-[#9E82B8] cursor-default"
              >
                Current plan
              </button>
            </div>

            <ul className="mt-7 space-y-3.5 text-sm text-[#C8B3D8]">
              {BASIC_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#9B80B3]" strokeWidth={2.25} />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Card: Pro (Highlighted Luxury Plum + Gold Framing) */}
          <div className="relative flex flex-col rounded-2xl border-2 border-[#D9B65B]/75 bg-gradient-to-b from-[#340E4E] via-[#290A3F] to-[#200633] p-6 sm:p-7 shadow-xl shadow-fuchsia-950/50">
            {/* Top-Right Brushed Gold POPULAR Badge */}
            <span className="absolute right-5 top-5 inline-flex items-center gap-1 rounded-full border border-[#F4DA8C]/60 bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#1A0526] shadow-xs">
              <Crown className="h-3 w-3 text-[#1A0526] shrink-0" />
              <span>POPULAR</span>
            </span>

            <div className="pr-24">
              <h3 className="text-xl font-bold text-[#F6E29E]">Pro</h3>
              <p className="mt-1 text-sm text-[#D8C5E8]">
                Automated formula repair, high-volume files &amp; board analytics
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-baseline gap-2">
              <span className="text-lg font-medium text-[#9B80B3] line-through tabular-nums">
                $50.00
              </span>
              <span className="text-3xl font-bold tracking-tight text-white tabular-nums">
                $40.00
              </span>
              <span className="text-sm font-medium text-[#C8B3D8]">/ month</span>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={bypassSubmitting}
                onClick={() => handleLaunchCheckout('pro')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] py-3.5 px-6 text-sm font-bold text-[#1A0526] shadow-lg shadow-[#D9B450]/25 transition-all disabled:opacity-60 cursor-pointer"
              >
                <Lock className="h-4 w-4 shrink-0" />
                <span>Upgrade Securely</span>
              </button>

              <p className="text-center text-[11px] font-medium text-emerald-300 leading-relaxed">
                ✓ 14-Day Money-Back Guarantee &nbsp;•&nbsp; ✓ Cancel Anytime &nbsp;•&nbsp; ✓ Instant Digital Invoice
              </p>
            </div>

            <ul className="mt-6 space-y-3 text-sm text-[#EFE5F8]">
              {PRO_FEATURES.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <Check
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                    strokeWidth={2.75}
                  />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>

            {/* Secondary Pay-Per-Use Pack Link */}
            <div className="mt-6 border-t border-[#532373] pt-4 text-center">
              <button
                type="button"
                disabled={bypassSubmitting}
                onClick={() => handleLaunchCheckout('token_pack')}
                className="text-xs font-semibold text-[#F4DA8C] hover:text-white underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
              >
                Need casual usage? Get 15 file cleans for $5 (Pay-Per-Use Pack)
              </button>
            </div>
          </div>
        </div>

        {/* Dedicated Anti-Scam Security Trust Box */}
        <div className="mt-6 rounded-2xl border border-[#4E216B] bg-[#1A0529]/90 p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/12 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1.5 text-xs leading-relaxed text-[#C8B3D8]">
              <p className="text-[#E9DCF4]">
                Your card security is our top priority. We never store or handle your credit card numbers. All payments are processed directly through Paddle&apos;s PCI-DSS Level 1 compliant infrastructure with 3D Secure two-factor authentication.
              </p>
              <p className="font-semibold text-[#A98DC2]">
                Supports Visa, Mastercard, American Express, Apple Pay, and PayPal.
              </p>
            </div>
          </div>
        </div>

        {/* Discreet Sandbox Footer */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#461B63] pt-4 text-xs text-[#A589BE]">
          <span>
            Sandbox mode active • Test payments with card{' '}
            <span className="font-mono text-[#F4DA8C]">4242 4242 4242 4242</span>
          </span>
          <button
            type="button"
            disabled={bypassSubmitting}
            onClick={() => void handleSandboxMockUpgrade('pro')}
            className="inline-flex items-center gap-1.5 font-medium text-[#E6C875] hover:text-white underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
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
