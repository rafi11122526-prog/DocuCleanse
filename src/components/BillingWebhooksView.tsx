import { useEffect, useState } from 'react';
import { CreditCard, Send, Terminal } from 'lucide-react';
import { dispatchTestWebhook, fetchBillingStatus } from '../services/api';
import type { BillingEvent, QuotaSnapshot } from '../types';

interface BillingWebhooksViewProps {
  quota: QuotaSnapshot | null;
  onOpenPaywall: (reason: string) => void;
  onQuotaUpdated: (quota: QuotaSnapshot, message: string) => void;
}

type PaddleEventKind = 'subscription.activated' | 'transaction.completed' | 'subscription.canceled';

export function BillingWebhooksView({
  quota,
  onOpenPaywall,
  onQuotaUpdated,
}: BillingWebhooksViewProps) {
  const [events, setEvents] = useState<BillingEvent[]>([]);
  const [provider, setProvider] = useState<'paddle' | 'stripe'>('paddle');
  const [paddleEventKind, setPaddleEventKind] =
    useState<PaddleEventKind>('subscription.activated');
  const [stripeTier, setStripeTier] = useState<'pro' | 'token_pack'>('pro');
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [lastWebhookResponse, setLastWebhookResponse] = useState<string | null>(null);

  const loadBillingStatus = async () => {
    try {
      const data = await fetchBillingStatus();
      setEvents(data.events || []);
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    loadBillingStatus();
  }, [quota?.plan, quota?.tokenBalance]);

  const samplePayload =
    provider === 'paddle'
      ? {
          event_id: 'evt_pdl_test_2026',
          event_type: paddleEventKind,
          data: {
            custom_data: {
              userId: quota?.userId || 'usr_demo_freelancer',
              plan:
                paddleEventKind === 'transaction.completed'
                  ? 'token_pack'
                  : paddleEventKind === 'subscription.canceled'
                  ? 'free'
                  : 'pro',
              tokensToAdd: paddleEventKind === 'transaction.completed' ? 15 : 0,
            },
            details: {
              totals: {
                total:
                  paddleEventKind === 'transaction.completed'
                    ? '500'
                    : paddleEventKind === 'subscription.canceled'
                    ? '0'
                    : '4000',
              },
            },
            items: [
              {
                price: {
                  id:
                    paddleEventKind === 'transaction.completed'
                      ? /^pri_[a-z0-9]{20,}$/.test(
                          String(import.meta.env.VITE_PADDLE_TOKEN_PACK_PRICE_ID || '').trim()
                        )
                        ? String(import.meta.env.VITE_PADDLE_TOKEN_PACK_PRICE_ID).trim()
                        : 'pri_01m7s0y3v873p7gxwr0v1ggc6c'
                      : /^pri_[a-z0-9]{20,}$/.test(
                          String(import.meta.env.VITE_PADDLE_PRO_PRICE_ID || '').trim()
                        )
                      ? String(import.meta.env.VITE_PADDLE_PRO_PRICE_ID).trim()
                      : 'pri_01m7r5t4g1487ktfj68gzrs431',
                },
              },
            ],
          },
        }
      : {
          id: 'evt_stripe_test_2026',
          type: 'checkout.session.completed',
          data: {
            object: {
              amount_total: stripeTier === 'pro' ? 4000 : 500,
              metadata: {
                userId: quota?.userId || 'usr_demo_freelancer',
                tier: stripeTier,
                tokensToAdd: stripeTier === 'token_pack' ? 15 : 0,
              },
            },
          },
        };

  const handleDispatchWebhook = async () => {
    setTestingWebhook(true);
    try {
      const data = await dispatchTestWebhook(provider, samplePayload);
      setLastWebhookResponse(JSON.stringify(data, null, 2));
      if (data.quota) {
        const label =
          provider === 'paddle'
            ? paddleEventKind
            : stripeTier === 'pro'
            ? 'Pro ($40/mo)'
            : '15-Token Pack ($5)';
        onQuotaUpdated(data.quota, `Processed ${provider} webhook (${label}).`);
      }
      await loadBillingStatus();
    } catch (err) {
      setLastWebhookResponse(
        JSON.stringify(
          { error: err instanceof Error ? err.message : 'Webhook failed' },
          null,
          2
        )
      );
    } finally {
      setTestingWebhook(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">
            Plans, Limits &amp; Payment Webhooks
          </h1>
          <p className="mt-1 text-xs text-[#C8B3D8]">
            Transparent unit economics, quota enforcement, and live Paddle Billing / Stripe webhook handlers.
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onOpenPaywall('Select a Pro subscription or Pay-Per-Use Token Pack.')
          }
          className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-4 py-2 text-xs font-bold text-[#1A0526] transition-all whitespace-nowrap shrink-0 self-start cursor-pointer"
        >
          <CreditCard className="h-3.5 w-3.5" />
          <span>Open Checkout Modal</span>
        </button>
      </div>

      {/* Concrete Tier Matrix */}
      <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[#461B63] bg-[#1A0529] text-xs font-semibold text-[#C8B3D8]">
              <th className="py-3.5 px-5">Capability</th>
              <th className="py-3.5 px-5">Free Starter (For Solo Evaluation)</th>
              <th className="py-3.5 px-5">Token Pack (For Occasional Closes)</th>
              <th className="py-3.5 px-5">
                <span className="inline-flex items-center rounded-md border border-[#D9B65B]/55 bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] px-2.5 py-1 text-[11px] font-bold text-[#1A0526]">
                  Pro Tier (For Agencies &amp; Accounting)
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#3D1557] text-xs">
            <tr>
              <td className="py-3 px-5 font-medium text-white">Pricing</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">$0 / month</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">$5 one-time (15 cleans)</td>
              <td className="py-3 px-5 font-mono tabular-nums font-semibold text-[#F4DA8C]">$40 / month</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-medium text-white">
                Monthly Clean Quota
              </td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">3 file cleans / month</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">15 non-expiring tokens</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#F4DA8C]">Unlimited cleans</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-medium text-white">
                Max Rows Per File
              </td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">50 rows</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#C8B3D8]">Unlimited rows</td>
              <td className="py-3 px-5 font-mono tabular-nums text-[#F4DA8C]">Unlimited rows</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-medium text-white">
                Export Formats
              </td>
              <td className="py-3 px-5 text-[#C8B3D8]">Clean CSV</td>
              <td className="py-3 px-5 text-[#C8B3D8]">CSV, Multi-sheet XLSX, Summary PDF</td>
              <td className="py-3 px-5 text-white">CSV, Multi-sheet XLSX, Summary PDF</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-medium text-white">
                Formula &amp; Schema Audit
              </td>
              <td className="py-3 px-5 text-[#C8B3D8]">Standard normalization</td>
              <td className="py-3 px-5 text-[#C8B3D8]">Full Excel formula &amp; schema audit</td>
              <td className="py-3 px-5 text-white">Full Excel formula &amp; schema audit</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Webhook Endpoint Tester */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#E6C875]" />
              <h2 className="text-sm font-semibold text-white">
                Live Webhook Simulator
              </h2>
            </div>
            <span className="font-mono text-[11px] text-[#BFA9D1]">
              POST /api/billing/webhook/{provider}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1">
              <button
                type="button"
                onClick={() => setProvider('paddle')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  provider === 'paddle'
                    ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                    : 'text-[#C8B3D8] hover:text-white border border-transparent'
                }`}
              >
                Paddle Billing
              </button>
              <button
                type="button"
                onClick={() => setProvider('stripe')}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  provider === 'stripe'
                    ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                    : 'text-[#C8B3D8] hover:text-white border border-transparent'
                }`}
              >
                Stripe Webhook
              </button>
            </div>

            {provider === 'paddle' ? (
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1">
                {(
                  [
                    { id: 'subscription.activated', label: 'subscription.activated' },
                    { id: 'transaction.completed', label: 'transaction.completed (+15)' },
                    { id: 'subscription.canceled', label: 'subscription.canceled' },
                  ] as const
                ).map((evt) => (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => setPaddleEventKind(evt.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-mono font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      paddleEventKind === evt.id
                        ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                        : 'text-[#C8B3D8] hover:text-white border border-transparent'
                    }`}
                  >
                    {evt.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1">
                <button
                  type="button"
                  onClick={() => setStripeTier('pro')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stripeTier === 'pro'
                      ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                      : 'text-[#C8B3D8] hover:text-white border border-transparent'
                  }`}
                >
                  Grant Pro ($40)
                </button>
                <button
                  type="button"
                  onClick={() => setStripeTier('token_pack')}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stripeTier === 'token_pack'
                      ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                      : 'text-[#C8B3D8] hover:text-white border border-transparent'
                  }`}
                >
                  Grant 15 Tokens ($5)
                </button>
              </div>
            )}
          </div>

          <pre className="rounded-lg border border-[#461B63] bg-[#160422] p-3 text-[11px] font-mono text-[#E4D5F2] overflow-x-auto">
            {JSON.stringify(samplePayload, null, 2)}
          </pre>

          <button
            type="button"
            disabled={testingWebhook}
            onClick={handleDispatchWebhook}
            className="flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-4 py-2 text-xs font-bold text-[#1A0526] transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{testingWebhook ? 'Dispatching...' : 'Send Test Webhook Event'}</span>
          </button>

          {lastWebhookResponse && (
            <pre className="rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-44">
              {lastWebhookResponse}
            </pre>
          )}
        </div>

        {/* Persisted Billing Events */}
        <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-hidden shadow-sm">
          <div className="border-b border-[#461B63] px-5 py-4">
            <h2 className="text-sm font-semibold text-white">
              Billing Event Log (SQLite)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#461B63] bg-[#1A0529] text-[11px] font-semibold text-[#BFA9D1]">
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Tier</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3D1557] text-xs font-mono tabular-nums">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center font-sans text-[#BFA9D1]">
                      No billing events logged yet. Complete a sandbox checkout or send a test webhook.
                    </td>
                  </tr>
                ) : (
                  events.map((evt) => (
                    <tr key={evt.id} className="hover:bg-[#2E0D44]/70">
                      <td className="py-2.5 px-4 text-white">
                        {evt.provider}
                      </td>
                      <td className="py-2.5 px-4 text-[#C8B3D8]">
                        {evt.event_type}
                      </td>
                      <td className="py-2.5 px-4 text-[#F4DA8C]">
                        {evt.plan_granted}
                      </td>
                      <td className="py-2.5 px-4 text-right text-white">
                        ${(evt.amount_cents / 100).toFixed(2)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
