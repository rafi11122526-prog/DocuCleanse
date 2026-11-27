import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  RefreshCw,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import {
  fetchBillingConfig,
  fetchBillingStatus,
  type LiveBillingConfig,
} from '../services/api';
import type { BillingEvent, QuotaSnapshot } from '../types';

interface BillingWebhooksViewProps {
  quota: QuotaSnapshot | null;
  onOpenPaywall: (reason: string) => void;
  onQuotaUpdated: (quota: QuotaSnapshot, message: string) => void;
}

const REQUIRED_PADDLE_EVENTS = [
  'subscription.created',
  'subscription.activated',
  'subscription.updated',
  'subscription.canceled',
  'transaction.completed',
  'transaction.paid',
] as const;

export function BillingWebhooksView({
  quota,
  onOpenPaywall,
  onQuotaUpdated,
}: BillingWebhooksViewProps) {
  const [events, setEvents] = useState<BillingEvent[]>([]);
  const [config, setConfig] = useState<LiveBillingConfig | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/billing/webhook/paddle`
      : '/api/billing/webhook/paddle';

  const loadBillingData = async (syncQuota = false) => {
    setRefreshing(true);
    try {
      const [statusData, configData] = await Promise.all([
        fetchBillingStatus(),
        fetchBillingConfig().catch(() => null),
      ]);
      setEvents(statusData.events || []);
      if (configData) setConfig(configData);
      if (syncQuota && statusData.quota) {
        onQuotaUpdated(statusData.quota, 'Synced live billing status from server.');
      }
    } catch {
      // ignore transient error
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadBillingData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quota?.plan, quota?.tokenBalance]);

  const handleCopyWebhookUrl = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const readinessItems = config
    ? [
        {
          key: 'PADDLE_API_KEY',
          desc: config.checks.apiKey.isSandboxKey
            ? 'Sandbox key detected — replace with Live pdl_live_ key'
            : 'Live Server API Key (pdl_live_...)',
          ok: config.checks.apiKey.configured,
        },
        {
          key: 'PADDLE_WEBHOOK_SECRET_KEY',
          desc: 'Live Webhook Signing Secret (pdl_ntfset_...)',
          ok: config.checks.webhookSecret.configured,
        },
        {
          key: 'VITE_PADDLE_CLIENT_TOKEN',
          desc: config.checks.clientToken.isSandboxToken
            ? 'Sandbox token detected — replace with Live live_ token'
            : 'Live Client-Side Token (live_...)',
          ok: config.checks.clientToken.configured,
        },
        {
          key: 'VITE_PADDLE_PRO_PRICE_ID',
          desc: 'Live Pro Subscription Price ID ($40/mo · pri_...)',
          ok: config.checks.proPriceId.configured,
        },
        {
          key: 'VITE_PADDLE_TOKEN_PACK_PRICE_ID',
          desc: 'Live 15-Clean Token Pack Price ID ($5 · pri_...)',
          ok: config.checks.tokenPackPriceId.configured,
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">
              Live Plans, Limits &amp; Payment Webhooks
            </h1>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Paddle Production Mode
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Verified real-money billing via Paddle Live (api.paddle.com) with HMAC SHA-256 webhook signature enforcement.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadBillingData(true)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Sync Status</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenPaywall('Select a Live Pro subscription or Pay-Per-Use Token Pack.')
            }
            className="flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CreditCard className="h-3.5 w-3.5" />
            <span>Open Live Checkout</span>
          </button>
        </div>
      </div>

      {/* Concrete Tier Matrix */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <th className="py-3.5 px-5">Capability</th>
              <th className="py-3.5 px-5">Free Starter (For Solo Evaluation)</th>
              <th className="py-3.5 px-5">Token Pack (For Occasional Closes)</th>
              <th className="py-3.5 px-5">
                <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-2.5 py-1 text-[11px] font-bold text-amber-300 shadow-xs">
                  <Crown className="h-3 w-3 shrink-0" />
                  <span>Pro Tier (For Agencies &amp; Accounting)</span>
                </span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-xs">
            <tr>
              <td className="py-3 px-5 font-semibold text-slate-900">Pricing</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">$0 / month</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">$5 one-time (15 cleans)</td>
              <td className="py-3 px-5 font-mono tabular-nums font-bold text-blue-700">$40 / month</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-semibold text-slate-900">Monthly Clean Quota</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">3 file cleans / month</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">15 non-expiring tokens</td>
              <td className="py-3 px-5 font-mono tabular-nums font-semibold text-emerald-700">Unlimited cleans</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-semibold text-slate-900">Max Rows Per File</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">50 rows</td>
              <td className="py-3 px-5 font-mono tabular-nums text-slate-600">Unlimited rows</td>
              <td className="py-3 px-5 font-mono tabular-nums font-semibold text-emerald-700">Unlimited rows</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-semibold text-slate-900">Export Formats</td>
              <td className="py-3 px-5 text-slate-600">Clean CSV</td>
              <td className="py-3 px-5 text-slate-600">CSV, Multi-sheet XLSX, Summary PDF</td>
              <td className="py-3 px-5 font-medium text-slate-900">CSV, Multi-sheet XLSX, Summary PDF</td>
            </tr>
            <tr>
              <td className="py-3 px-5 font-semibold text-slate-900">Formula &amp; Schema Audit</td>
              <td className="py-3 px-5 text-slate-600">Standard normalization</td>
              <td className="py-3 px-5 text-slate-600">Full Excel formula &amp; schema audit</td>
              <td className="py-3 px-5 font-medium text-slate-900">Full Excel formula &amp; schema audit</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Live Paddle Readiness & Webhook Endpoint + Persisted Billing Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Webhook className="h-4 w-4 text-blue-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                Paddle Live Production Setup
              </h2>
            </div>
            {config?.isConfigured ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <ShieldCheck className="h-3.5 w-3.5" />
                Ready for Live Payments
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                <AlertTriangle className="h-3.5 w-3.5" />
                Secrets Required
              </span>
            )}
          </div>

          {/* Copyable Live Webhook Endpoint */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Live Webhook Destination URL (Paddle → Developer Tools → Notifications)
              </span>
              <button
                type="button"
                onClick={() => void handleCopyWebhookUrl()}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 px-2 py-1 text-[11px] font-semibold text-blue-700 cursor-pointer"
              >
                {copiedUrl ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="font-mono text-xs font-medium text-slate-900 break-all">{webhookUrl}</div>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {REQUIRED_PADDLE_EVENTS.map((evt) => (
                <span
                  key={evt}
                  className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700"
                >
                  {evt}
                </span>
              ))}
            </div>
          </div>

          {/* Live Environment Checklist */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              AI Studio Secrets Checklist (vendors.paddle.com Live)
            </div>
            <ul className="space-y-2 text-xs">
              {readinessItems.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-semibold text-slate-900">{item.key}</div>
                    <div className="text-[11px] text-slate-600">{item.desc}</div>
                  </div>
                  {item.ok ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold shrink-0">
                      <CheckCircle2 className="h-4 w-4" />
                      Set
                    </span>
                  ) : (
                    <span className="text-amber-700 font-semibold shrink-0">Missing</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Persisted Live Billing Events */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4 flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Verified Billing Event Log (SQLite)
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              HMAC SHA-256 Enforced
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Event</th>
                  <th className="py-2.5 px-4">Tier</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 px-4 text-center font-sans text-slate-500">
                      No live billing events recorded yet. Verified Paddle Live subscriptions and token purchases will appear here automatically.
                    </td>
                  </tr>
                ) : (
                  events.map((evt) => (
                    <tr key={evt.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-semibold text-slate-900">{evt.provider}</td>
                      <td className="py-2.5 px-4 text-slate-600">{evt.event_type}</td>
                      <td className="py-2.5 px-4 font-semibold text-blue-700">{evt.plan_granted}</td>
                      <td className="py-2.5 px-4 text-right font-semibold text-slate-900">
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
