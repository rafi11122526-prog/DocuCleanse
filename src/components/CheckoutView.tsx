import { useEffect, useRef, useState } from 'react';
import type { Paddle } from '@paddle/paddle-js';
import {
  ArrowLeft,
  Check,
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

        // Clear any prior inline iframe contents before mounting the selected plan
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
            theme: 'light',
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
          // Ensure loading spinner clears even if Paddle finishes rendering silently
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
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-950 bg-[radial-gradient(ellipse_at_top_left,_rgba(16,185,129,0.12),_transparent_45%),radial-gradient(ellipse_at_bottom_right,_rgba(59,130,246,0.12),_transparent_45%)] min-h-screen text-slate-100 p-4 sm:p-6 lg:p-10 flex items-center justify-center docu-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="executive-checkout-title"
    >
      <div className="my-auto w-full max-w-5xl rounded-3xl border border-slate-800 bg-slate-900/90 backdrop-blur-xl shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN (5 of 12): VALUE & TRUST SIDEBAR */}
        <aside className="lg:col-span-5 flex flex-col justify-between gap-7 p-7 sm:p-9 bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 border-b lg:border-b-0 lg:border-r border-slate-800/90">
          <div className="space-y-6">
            {/* Header & Active Test Mode Badge */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="executive-checkout-title"
                  className="text-xl sm:text-2xl font-bold tracking-tight text-white"
                >
                  {isProPlan ? 'DocuCleanse Pro' : 'DocuCleanse Token Pack'}
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.28)]">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{isSandbox ? 'ACTIVE TEST MODE' : 'ENCRYPTED LIVE'}</span>
                </span>
              </div>

              {/* Compact Plan Switcher */}
              <div className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-950/80 p-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSwitchPlan('pro')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    isProPlan
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  Pro · $40/mo
                </button>
                <button
                  type="button"
                  onClick={() => onSwitchPlan('token_pack')}
                  className={`rounded-full px-3 py-1 font-semibold transition-all cursor-pointer ${
                    !isProPlan
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  15-Clean Pack · $5
                </button>
              </div>
            </div>

            {/* Price Display */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-950/60 p-5">
              <div className="flex flex-wrap items-baseline gap-2">
                {isProPlan && (
                  <span className="text-base font-medium text-slate-500 line-through tabular-nums">
                    $50.00
                  </span>
                )}
                <span className="text-3xl sm:text-4xl font-bold tracking-tight text-white tabular-nums">
                  {isProPlan ? '$40.00' : '$5.00'}
                </span>
                <span className="text-sm font-medium text-slate-400">
                  {isProPlan ? '/ month' : 'one-time · 15 cleans'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-emerald-400/90 font-medium">
                All taxes included (inc. VAT)
              </p>
            </div>

            {/* Emerald Feature Checklist */}
            <ul className="space-y-3 text-sm text-slate-200">
              {CHECKOUT_FEATURES.map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                    <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                  </span>
                  <span className="leading-snug">{item}</span>
                </li>
              ))}
            </ul>

            {/* Trust & Guarantee Box */}
            <div className="rounded-2xl border border-slate-800 bg-slate-950/75 p-4 space-y-2.5 text-xs text-slate-300">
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
          <div className="border-t border-slate-800/80 pt-4 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-400">
            <span>Rafi Digital Studio • Institutional Assurance</span>
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          </div>
        </aside>

        {/* RIGHT COLUMN (7 of 12): SLEEK PAYMENT CONTAINER */}
        <section className="lg:col-span-7 p-4 sm:p-6 lg:p-7 flex flex-col justify-center bg-slate-950/40">
          <div className="rounded-2xl p-6 sm:p-8 bg-white text-slate-900 shadow-inner flex flex-col justify-between min-h-[580px]">
            {/* Top Bar: Back to Workspace & Paddle Security Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <button
                type="button"
                onClick={handleReturnToWorkspace}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition-colors cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to Workspace</span>
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
                <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
                <span>Paddle 256-Bit SSL Checkout</span>
              </div>
            </div>

            {/* Dedicated Inline Paddle Checkout Frame */}
            <div className="relative flex-1 py-4 flex flex-col justify-center">
              {initializingFrame && !checkoutLoaded && !frameFailed && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-white/95 rounded-xl">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  <span className="text-xs font-medium text-slate-500">
                    Connecting to Paddle PCI-DSS Level 1 Checkout...
                  </span>
                </div>
              )}

              <div
                id="paddle-checkout-container"
                className="paddle-checkout-container w-full min-h-[450px]"
              />

              {(frameFailed || checkoutError) && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-2">
                  <p className="font-semibold">
                    {checkoutError || 'Inline checkout frame could not connect in this preview iframe.'}
                  </p>
                  {isSandbox && (
                    <button
                      type="button"
                      disabled={bypassSubmitting}
                      onClick={() => void onSandboxMockUpgrade(plan)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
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
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <p className="text-[11px] leading-relaxed text-slate-500 text-center">
                Payments secured and processed by Paddle (Merchant of Record). Your full card details never touch our application.
              </p>

              {isSandbox && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2 text-[11px] text-slate-500">
                  <span>
                    Test card:{' '}
                    <span className="font-mono font-semibold text-slate-700">
                      4242 4242 4242 4242
                    </span>
                  </span>
                  <button
                    type="button"
                    disabled={bypassSubmitting}
                    onClick={() => void onSandboxMockUpgrade(plan)}
                    className="font-semibold text-emerald-700 hover:text-emerald-900 underline underline-offset-4 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {bypassSubmitting ? 'Activating...' : 'Test / Bypass Upgrade (Sandbox Mock)'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
