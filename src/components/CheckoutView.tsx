import { useEffect, useRef, useState } from 'react';
import type { Paddle } from '@paddle/paddle-js';
import {
  ArrowLeft,
  Check,
  Crown,
  Loader2,
  Lock,
  ShieldCheck,
  Zap,
} from 'lucide-react';

interface CheckoutViewProps {
  plan: 'pro' | 'token_pack';
  priceId: string;
  userId: string;
  isSandbox: boolean;
  checkoutLoaded: boolean;
  checkoutError: string | null;
  ensurePaddleInstance: () => Promise<Paddle | null>;
  onSwitchPlan: (plan: 'pro' | 'token_pack') => void;
  onBackToWorkspace: () => void;
  onSandboxMockUpgrade: (plan: 'pro' | 'token_pack') => Promise<void>;
  bypassSubmitting: boolean;
}

const CHECKOUT_FEATURES = [
  'Unlimited row ingestion & streaming',
  'Auto-repair broken formulas (#REF!, #DIV/0!)',
  'Multi-sheet XLSX + Certified Audit PDF',
  'Multi-currency segregation (USD, EUR, GBP)',
  'Ephemeral RAM Privacy Shield (GDPR ready)',
] as const;

export function CheckoutView({
  plan,
  priceId,
  userId,
  isSandbox,
  checkoutLoaded,
  checkoutError,
  ensurePaddleInstance,
  onSwitchPlan,
  onBackToWorkspace,
  onSandboxMockUpgrade,
  bypassSubmitting,
}: CheckoutViewProps) {
  const [initializingFrame, setInitializingFrame] = useState(true);
  const [frameFailed, setFrameFailed] = useState(false);
  const paddleInstanceRef = useRef<Paddle | null>(null);

  useEffect(() => {
    let cancelled = false;
    setInitializingFrame(true);
    setFrameFailed(false);

    const mountInlineCheckout = async () => {
      try {
        const instance = await ensurePaddleInstance();
        if (cancelled) return;
        if (!instance) {
          setFrameFailed(true);
          setInitializingFrame(false);
          return;
        }
        paddleInstanceRef.current = instance;

        const container = document.getElementById('paddle-checkout-container');
        if (container) {
          container.innerHTML = '';
        }

        instance.Checkout.open({
          items: [{ priceId, quantity: 1 }],
          customData: {
            userId,
            plan,
          },
          settings: {
            displayMode: 'inline',
            theme: 'dark',
            frameTarget: 'paddle-checkout-container',
            frameInitialHeight: 450,
            frameStyle:
              'width: 100%; min-width: 312px; background-color: transparent; border: none;',
            variant: 'one-page',
            successUrl: window.location.origin + '/welcome',
          },
        });
      } catch {
        if (!cancelled) {
          setFrameFailed(true);
        }
      } finally {
        if (!cancelled) {
          window.setTimeout(() => {
            if (!cancelled) setInitializingFrame(false);
          }, 900);
        }
      }
    };

    void mountInlineCheckout();

    return () => {
      cancelled = true;
      try {
        paddleInstanceRef.current?.Checkout.close();
      } catch {
        // Ignore close errors during unmount
      }
    };
  }, [ensurePaddleInstance, plan, priceId, userId]);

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

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto plum-royal-canvas min-h-screen text-[#FBF7FF] p-4 sm:p-6 lg:p-10 flex items-center justify-center docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="executive-checkout-title"
    >
      <div className="my-auto w-full max-w-5xl rounded-3xl border border-[#D9B65B]/45 bg-[#200633]/95 shadow-2xl shadow-[#08010D]/80 overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN (5 of 12): IMPERIAL PLUM & GOLD VALUE SIDEBAR */}
        <aside className="lg:col-span-5 flex flex-col justify-between gap-7 p-7 sm:p-9 bg-gradient-to-b from-[#300C49] via-[#25083A] to-[#1B052B] border-b lg:border-b-0 lg:border-r border-[#4E216B]">
          <div className="space-y-6">
            {/* Header & Brushed Gold Badge */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="executive-checkout-title"
                  className="font-serif text-xl sm:text-2xl font-bold tracking-tight text-white"
                >
                  {isProPlan ? 'DocuCleanse Pro' : 'DocuCleanse Token Pack'}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#D9B65B]/60 bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#1A0526] shadow-xs">
                  <Crown className="h-3 w-3 text-[#1A0526] shrink-0" />
                  <span>{isSandbox ? 'ACTIVE TEST MODE' : 'PRO LIVE'}</span>
                </span>
              </div>

              {/* Compact Plan Switcher */}
              <div className="inline-flex items-center gap-1 rounded-full border border-[#562576] bg-[#1A0529] p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSwitchPlan('pro')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    isProPlan
                      ? 'bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] text-[#1A0526]'
                      : 'text-[#C8B3D8] hover:text-white'
                  }`}
                >
                  Pro · $40/mo
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchPlan('token_pack')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    !isProPlan
                      ? 'bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] text-[#1A0526]'
                      : 'text-[#C8B3D8] hover:text-white'
                  }`}
                >
                  15-Clean Pack · $5
                </button>
              </div>
            </div>

            {/* Price Display */}
            <div className="rounded-2xl border border-[#D9B65B]/40 bg-[#1A0529]/90 p-5">
              <div className="flex flex-wrap items-baseline gap-2">
                {isProPlan && (
                  <span className="text-base font-medium text-[#9B80B3] line-through tabular-nums">
                    $50.00
                  </span>
                )}
                <span className="text-3xl sm:text-4xl font-bold tracking-tight gold-shimmer-text tabular-nums">
                  {isProPlan ? '$40.00' : '$5.00'}
                </span>
                <span className="text-sm font-medium text-[#C8B3D8]">
                  {isProPlan ? '/ month' : 'one-time · 15 cleans'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-emerald-300 font-semibold">
                All taxes included (inc. VAT)
              </p>
            </div>

            {/* Bold Emerald Feature Checklist */}
            <ul className="space-y-3 text-sm text-[#EFE5F8]">
              {CHECKOUT_FEATURES.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                  </span>
                  <span className="leading-snug font-medium">{item}</span>
                </li>
              ))}
            </ul>

            {/* Trust & Guarantee Box */}
            <div className="rounded-2xl border border-[#4E216B] bg-[#1A0529]/80 p-4 space-y-2.5 text-xs text-[#E4D5F2]">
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
          <div className="border-t border-[#461B63] pt-4 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#C8B3D8]">
            <span>Rafi Digital Studio • Institutional Assurance</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          </div>
        </aside>

        {/* RIGHT COLUMN (7 of 12): DARK VELVET PLUM PAYMENT CONTAINER */}
        <section className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between bg-[#1B052B] min-h-[580px]">
          {/* Top Bar: Back to Workspace & Paddle Security Indicator */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#461B63] pb-4">
            <button
              type="button"
              onClick={handleReturnToWorkspace}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#5A297A] bg-[#290B3D] px-3.5 py-1.5 text-xs font-semibold text-[#F5ECFF] hover:bg-[#381252] hover:border-[#D9B65B]/55 transition-colors cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Workspace</span>
            </button>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/12 px-3 py-1 text-[11px] font-semibold text-emerald-300">
              <Lock className="h-3 w-3 text-emerald-400 shrink-0" />
              <span>Paddle 256-Bit SSL Checkout</span>
            </div>
          </div>

          {/* Dedicated Inline Paddle Checkout Frame */}
          <div className="relative flex-1 py-4 flex flex-col justify-center">
            {initializingFrame && !checkoutLoaded && !frameFailed && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#1B052B]/95 rounded-2xl">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D9B65B]/45 bg-[#2E0C45]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#F2DC92]" />
                </div>
                <span className="text-xs font-semibold text-[#E8DAF5]">
                  Connecting to Paddle PCI-DSS Level 1 Checkout...
                </span>
                <div className="w-full max-w-xs space-y-2 pt-1">
                  <div className="h-2.5 w-3/4 mx-auto rounded bg-[#34114C] animate-pulse" />
                  <div className="h-2.5 w-1/2 mx-auto rounded bg-[#34114C] animate-pulse" />
                </div>
              </div>
            )}

            <div
              id="paddle-checkout-container"
              className="paddle-checkout-container w-full min-h-[450px]"
            />

            {(frameFailed || checkoutError) && (
              <div className="mt-3 rounded-xl border border-[#D9B65B]/45 bg-[#2F0D46] px-4 py-3 text-xs text-[#F4DA8C] space-y-2">
                <p className="font-semibold">
                  {checkoutError || 'Inline checkout frame could not connect in this preview iframe.'}
                </p>
                {isSandbox && (
                  <button
                    type="button"
                    disabled={bypassSubmitting}
                    onClick={() => void onSandboxMockUpgrade(plan)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-4 py-2 text-xs font-bold text-[#1A0526] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {bypassSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {bypassSubmitting
                        ? 'Activating Sandbox Plan...'
                        : `Complete Instant Sandbox Activation (${isProPlan ? '$40/mo Pro' : '$5 Pack'})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Bottom Assurance & Discreet Sandbox Test Helper */}
          <div className="border-t border-[#461B63] pt-4 space-y-2.5">
            <p className="text-[11px] leading-relaxed text-[#A589BE] text-center">
              Payments secured and processed by Paddle (Merchant of Record). Your full card details never touch our application.
            </p>

            {isSandbox && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#25093A] border border-[#4E216B] px-3.5 py-2 text-[11px] text-[#C8B3D8]">
                <span>
                  Test card:{' '}
                  <span className="font-mono font-semibold text-[#F4DA8C]">
                    4242 4242 4242 4242
                  </span>
                </span>
                <button
                  type="button"
                  disabled={bypassSubmitting}
                  onClick={() => void onSandboxMockUpgrade(plan)}
                  className="font-semibold text-[#F4DA8C] hover:text-white underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {bypassSubmitting ? 'Activating...' : 'Test / Bypass Upgrade (Sandbox Mock)'}
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
