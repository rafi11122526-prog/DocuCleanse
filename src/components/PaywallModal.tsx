import { useCallback, useEffect, useRef, useState } from 'react';
import { initializePaddle, type Paddle } from '@paddle/paddle-js';
import { Check, Crown, Lock, ShieldCheck, X } from 'lucide-react';
import {
  DEMO_USER_ID,
  fetchBillingConfig,
  saveVerifiedPaddleSubscriptionToken,
  verifyLiveCheckout,
  type LiveBillingConfig,
} from '../services/api';
import type { PaywallContext, QuotaSnapshot } from '../types';
import { CheckoutView } from './CheckoutView';

interface PaywallModalProps {
  context: PaywallContext;
  quota: QuotaSnapshot | null;
  onClose: () => void;
  onUpgradeComplete: (quota: QuotaSnapshot, message: string) => void;
}

const PUBLIC_PADDLE_LIVE_CLIENT_TOKEN = 'live_34e16e01b14989e1468f5467513';

const BASIC_FEATURES = [
  'Up to 50 rows per file (3 cleans / month)',
  'Basic formula inspection',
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
  const [billingConfig, setBillingConfig] = useState<LiveBillingConfig | null>(null);
  const [activeCheckoutPlan, setActiveCheckoutPlan] = useState<'pro' | 'token_pack' | null>(null);
  const [checkoutLoaded, setCheckoutLoaded] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [checkoutErrorCode, setCheckoutErrorCode] = useState<string | null>(null);
  const [verifyingPayment, setVerifyingPayment] = useState(false);

  const paddleRef = useRef<Paddle | null>(paddle);
  paddleRef.current = paddle;
  const billingConfigRef = useRef<LiveBillingConfig | null>(billingConfig);
  billingConfigRef.current = billingConfig;

  const loadConfig = useCallback(async (): Promise<LiveBillingConfig | null> => {
    try {
      const cfg = await fetchBillingConfig();
      setBillingConfig(cfg);
      billingConfigRef.current = cfg;
      return cfg;
    } catch {
      return billingConfigRef.current;
    }
  }, []);

  const verifyAndActivateLiveCheckout = useCallback(
    async (ids: { transactionId?: string; subscriptionId?: string }) => {
      setVerifyingPayment(true);
      setCheckoutError(null);
      try {
        const result = await verifyLiveCheckout(ids);
        const confirmedId = ids.subscriptionId || ids.transactionId;
        if (confirmedId) {
          saveVerifiedPaddleSubscriptionToken(confirmedId);
        }
        setActiveCheckoutPlan(null);
        onUpgradeComplete(
          result.quota,
          result.message || 'Live payment verified — DocuCleanse Pro unlocked.'
        );
        onClose();
      } catch (err) {
        setCheckoutError(
          err instanceof Error
            ? err.message
            : 'Payment completed on Paddle, but server verification is still syncing. Refresh in a moment.'
        );
      } finally {
        setVerifyingPayment(false);
      }
    },
    [onUpgradeComplete, onClose]
  );

  const ensurePaddleInstance = useCallback(async (): Promise<Paddle | null> => {
    if (paddleRef.current) return paddleRef.current;

    const cfg = billingConfigRef.current || (await loadConfig());
    const envClientToken = String(import.meta.env.VITE_PADDLE_CLIENT_TOKEN || '')
      .trim()
      .replace(/^['"‘’“”]+|['"‘’“”]+$/g, '')
      .trim();
    const liveToken =
      cfg?.clientToken ||
      (/^live_[a-zA-Z0-9_-]{20,}$/.test(envClientToken)
        ? envClientToken
        : PUBLIC_PADDLE_LIVE_CLIENT_TOKEN);

    if (!liveToken) {
      return null;
    }

    try {
      const instance = await initializePaddle({
        environment: 'production',
        token: liveToken,
        eventCallback: (event) => {
          const rawEvent = event as unknown as Record<string, unknown>;
          const eventName = String(event.name || '');

          if (eventName === 'checkout.loaded') {
            setCheckoutLoaded(true);
            setCheckoutError(null);
            setCheckoutErrorCode(null);
            return;
          }

          if (eventName === 'checkout.completed') {
            const eventData = event.data as
              | {
                  id?: string;
                  transaction_id?: string;
                  subscription_id?: string;
                }
              | undefined;
            const transactionId =
              eventData?.transaction_id ||
              (eventData?.id?.startsWith('txn_') ? eventData.id : undefined);
            const subscriptionId =
              eventData?.subscription_id ||
              (eventData?.id?.startsWith('sub_') ? eventData.id : undefined);

            void verifyAndActivateLiveCheckout({ transactionId, subscriptionId });
            return;
          }

          if (eventName === 'checkout.closed') {
            return;
          }

          const nestedErr =
            rawEvent.error && typeof rawEvent.error === 'object'
              ? (rawEvent.error as Record<string, unknown>)
              : null;
          const nestedData =
            rawEvent.data && typeof rawEvent.data === 'object'
              ? (rawEvent.data as Record<string, unknown>)
              : null;
          const isPaddleErrorEvent =
            eventName === 'checkout.error' ||
            eventName === 'checkout.failed' ||
            eventName === 'checkout.payment.error' ||
            eventName === 'checkout.warning' ||
            eventName.includes('error') ||
            Boolean(rawEvent.error) ||
            Boolean(event.code);

          if (isPaddleErrorEvent) {
            const rawDetail =
              (typeof (event as { detail?: unknown }).detail === 'string'
                ? (event as { detail?: string }).detail
                : undefined) ||
              (typeof nestedErr?.detail === 'string' ? nestedErr.detail : undefined) ||
              (typeof nestedErr?.message === 'string' ? nestedErr.message : undefined) ||
              (typeof rawEvent.error === 'string' ? rawEvent.error : undefined) ||
              (typeof nestedData?.detail === 'string' ? nestedData.detail : undefined) ||
              'Paddle Live Checkout rejected this request (domain approval or origin mismatch).';

            const errCode = String(
              event.code ||
                nestedErr?.code ||
                nestedData?.code ||
                eventName ||
                'paddle_checkout_error'
            );

            const friendlyDetail =
              rawDetail.includes('transaction_checkout_not_enabled') ||
              errCode.includes('transaction_checkout_not_enabled')
                ? 'Paddle Live reported "transaction_checkout_not_enabled". Confirm in vendors.paddle.com that Live Checkout is active on your account, Default Payment Link is set to https://docucleans.com, and your domain is listed under Checkout → Website Approval.'
                : rawDetail;

            console.error('[Paddle Checkout Error]', {
              eventName,
              code: errCode,
              message: rawDetail,
              origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
              rawEvent,
            });

            setCheckoutErrorCode(
              rawDetail.includes('transaction_checkout_not_enabled')
                ? 'transaction_checkout_not_enabled'
                : errCode
            );
            setCheckoutError(friendlyDetail);
          }
        },
      });

      if (instance) {
        paddleRef.current = instance;
        setPaddle(instance);
        return instance;
      }

      console.error('[Paddle Initialize Error]', {
        code: 'paddle_sdk_unavailable',
        message: 'Paddle.Initialize returned undefined. Verify network access to cdn.paddle.com.',
        origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
      });
      return null;
    } catch (err) {
      const errObj = err as { code?: unknown; detail?: unknown; message?: unknown } | null;
      const errCode = String(errObj?.code || 'paddle_initialize_failed');
      const errMessage =
        err instanceof Error
          ? err.message
          : typeof errObj?.detail === 'string'
          ? errObj.detail
          : typeof errObj?.message === 'string'
          ? errObj.message
          : 'Failed to initialize Paddle Live SDK.';

      console.error('[Paddle Initialize Error]', {
        code: errCode,
        message: errMessage,
        origin: typeof window !== 'undefined' ? window.location.origin : 'unknown',
        error: err,
      });

      setCheckoutErrorCode(errCode);
      setCheckoutError(errMessage);
      return null;
    }
  }, [loadConfig, verifyAndActivateLiveCheckout]);

  useEffect(() => {
    if (!context.open) {
      setActiveCheckoutPlan(null);
      setCheckoutLoaded(false);
      setCheckoutError(null);
      setCheckoutErrorCode(null);
      setVerifyingPayment(false);
      return;
    }
    void loadConfig().then((cfg) => {
      if (cfg?.checkoutReady && !paddleRef.current) {
        void ensurePaddleInstance();
      }
    });
  }, [context.open, loadConfig, ensurePaddleInstance]);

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
    setCheckoutLoaded(false);
    setCheckoutError(null);
    setCheckoutErrorCode(null);
    setActiveCheckoutPlan(plan);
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

  if (activeCheckoutPlan) {
    return (
      <CheckoutView
        plan={activeCheckoutPlan}
        userId={quota?.userId || DEMO_USER_ID}
        billingConfig={billingConfig}
        checkoutLoaded={checkoutLoaded}
        checkoutError={checkoutError}
        checkoutErrorCode={checkoutErrorCode}
        verifyingPayment={verifyingPayment}
        ensurePaddleInstance={ensurePaddleInstance}
        onSwitchPlan={(nextPlan) => handleLaunchCheckout(nextPlan)}
        onBackToWorkspace={handleCloseAll}
      />
    );
  }

  // Executive Light Membership Plans Modal with Royal Violet & Gold Prestige Accents (Live Production Mode)
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-md p-4 docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="membership-plans-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseAll();
      }}
    >
      <div className="relative w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-3xl border border-slate-200 bg-white p-8 sm:p-10 shadow-2xl text-slate-900">
        {/* Close Button */}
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
          <div className="flex flex-wrap items-center gap-3">
            <h2
              id="membership-plans-title"
              className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900"
            >
              Membership plans
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Live Billing
            </span>
          </div>
          <p className="mt-1.5 text-sm text-slate-600">
            Choose the plan that fits your reconciliation workflow. Zero risk, 100% encrypted.
          </p>

          {/* Institutional SSL & PCI-DSS Security Banner */}
          <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800">
            <span>
              🔒 Bank-Grade 256-Bit SSL Encryption | Powered by Paddle (PCI-DSS Level 1 Certified Merchant of Record)
            </span>
          </div>

          {context.reason && (
            <p className="mt-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800">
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
              <p className="mt-1 text-sm text-slate-500">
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
                className="w-full rounded-full bg-slate-100 py-3 px-6 text-sm font-semibold text-slate-400 cursor-default"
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

          {/* Right Card: Pro (Highlighted Emerald Border + Royal Violet & Gold POPULAR Badge) */}
          <div className="relative flex flex-col rounded-2xl border-2 border-emerald-500 bg-[#FAFDFA] p-6 sm:p-7 shadow-md">
            {/* Top-Right Royal Violet & Gold POPULAR Badge */}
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
                $49.00
              </span>
              <span className="text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
                $29.00
              </span>
              <span className="text-sm font-medium text-slate-500">/ month</span>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={() => handleLaunchCheckout('pro')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald-600 hover:bg-emerald-700 py-3.5 px-6 text-sm font-bold text-white shadow-sm transition-colors cursor-pointer"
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
            <div className="mt-6 border-t border-emerald-200/70 pt-4 text-center">
              <button
                type="button"
                onClick={() => handleLaunchCheckout('token_pack')}
                className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline underline-offset-4 transition-colors cursor-pointer"
              >
                Need casual usage? Get 15 file cleans for $5 (Pay-Per-Use Pack)
              </button>
            </div>
          </div>
        </div>

        {/* Dedicated Anti-Scam Security Trust Box */}
        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5">
          <div className="flex items-start gap-3.5">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-600">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="space-y-1.5 text-xs leading-relaxed text-slate-600">
              <p className="text-slate-700">
                Your card security is our top priority. We never store or handle your credit card numbers. All payments are processed directly through Paddle&apos;s PCI-DSS Level 1 compliant live infrastructure with 3D Secure two-factor authentication.
              </p>
              <p className="font-semibold text-slate-500">
                Supports Visa, Mastercard, American Express, Apple Pay, and PayPal.
              </p>
            </div>
          </div>
        </div>

        {/* Live Production Billing Footer */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-slate-500">
          <span>Live Production Checkout • Real-time VAT &amp; digital receipt issued by Paddle</span>
          <span className="font-semibold text-emerald-700">
            {billingConfig?.isConfigured
              ? 'Paddle Live Connected'
              : billingConfig?.checkoutReady
              ? 'Paddle Live Checkout Ready'
              : 'Connecting to Paddle Live'}
          </span>
        </div>
      </div>
    </div>
  );
}
