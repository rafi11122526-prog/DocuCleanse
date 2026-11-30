import {
  CreditCard,
  Crown,
  FileSpreadsheet,
  History,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { QuotaSnapshot } from '../types';

export type ActiveTab = 'workspace' | 'history' | 'billing';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  quota: QuotaSnapshot | null;
  isPro: boolean;
  onOpenPaywall: (reason: string) => void;
  onDemoQuotaMode: (mode: 'reset_free' | 'exhaust_free') => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const SHOW_DEV_DEBUG_CONTROLS =
  typeof process !== 'undefined' && process.env?.NODE_ENV === 'development';

export function Sidebar({
  activeTab,
  onSelectTab,
  quota,
  isPro,
  onOpenPaywall,
  onDemoQuotaMode,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof FileSpreadsheet }> = [
    { id: 'workspace', label: 'Data Cleaner', icon: FileSpreadsheet },
    { id: 'history', label: 'Audit History', icon: History },
    { id: 'billing', label: 'Plans & Webhooks', icon: CreditCard },
  ];

  const freeUsed = quota?.freeCleansUsedThisMonth ?? 0;
  const freeLimit = quota?.freeCleansLimit ?? 3;
  const progressPct = isPro
    ? 100
    : Math.min(100, Math.round((freeUsed / Math.max(1, freeLimit)) * 100));

  const content = (
    <div className="flex h-full flex-col justify-between bg-white border-r border-slate-200 px-4 py-5">
      <div>
        <div className="flex items-center justify-between px-2 pb-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white font-display font-bold text-sm shadow-xs">
              DC
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              Docu<span className="text-blue-600">Cleanse</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1" aria-label="Main Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-4 border-t border-slate-200 pt-4">
        <div className="space-y-2.5 px-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            {isPro ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 shadow-xs">
                <Crown className="h-3 w-3 shrink-0" />
                <span>{quota?.plan === 'pro' ? 'Pro Active' : 'Pro Tokens'}</span>
              </span>
            ) : (
              <span className="font-semibold text-slate-900">Free Tier</span>
            )}
            <span className="font-mono tabular-nums text-slate-600">
              {isPro
                ? quota?.plan === 'pro'
                  ? 'Unlimited'
                  : `${quota?.tokenBalance ?? 0} tokens`
                : `${freeUsed}/${freeLimit} used`}
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full transition-all duration-200 ${
                isPro
                  ? 'bg-gradient-to-r from-violet-700 to-indigo-600'
                  : freeUsed >= freeLimit
                  ? 'bg-rose-600'
                  : 'bg-blue-600'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <p className="text-xs leading-relaxed text-slate-600">
            {isPro
              ? quota?.plan === 'pro'
                ? 'Unlimited rows, XLSX workbooks & PDF reports enabled.'
                : 'Pro exports & unlimited rows enabled via Token Pack.'
              : `Up to ${quota?.freeRowLimit ?? 50} rows/file · CSV export`}
          </p>

          {(!isPro || quota?.plan !== 'pro') && (
            <button
              type="button"
              onClick={() =>
                onOpenPaywall(
                  'Unlock unlimited file cleans, 50+ row spreadsheets, XLSX workbooks, and Pre-Audit Processing Report PDFs.'
                )
              }
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 hover:from-violet-800 hover:to-indigo-900 px-3 py-2.5 text-xs font-semibold text-amber-300 shadow-sm transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span>Upgrade to Pro ($29/mo)</span>
            </button>
          )}
        </div>

        {SHOW_DEV_DEBUG_CONTROLS && !isPro && (
          <div className="border-t border-slate-200 pt-3 px-1 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-500">
              Developer Quota Controls
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onDemoQuotaMode('exhaust_free')}
                className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ShieldAlert className="h-3 w-3 text-amber-600" />
                <span>Hit Limit</span>
              </button>
              <button
                type="button"
                onClick={() => onDemoQuotaMode('reset_free')}
                className="flex items-center justify-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3 text-slate-500" />
                <span>Reset Free</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[80vw] h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  );
}
