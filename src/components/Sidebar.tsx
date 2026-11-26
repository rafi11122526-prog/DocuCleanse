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
    <div className="flex h-full flex-col justify-between bg-[#1B062B] border-r border-[#461B63] px-4 py-5">
      <div>
        <div className="flex items-center justify-between px-2 pb-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#D9B65B]/60 bg-gradient-to-br from-[#F2DC92] via-[#D9B450] to-[#B68422] text-[#1A0526] font-serif font-bold text-sm shadow-sm shadow-[#D9B450]/20">
              DC
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              Docu<span className="text-[#E6C875]">Cleanse</span>
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden rounded-md p-1.5 text-[#C8B3D8] hover:bg-[#32104B] hover:text-white"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="space-y-1.5" aria-label="Main Navigation">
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
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border border-[#D9B65B]/40 bg-gradient-to-r from-[#451366] to-[#2F0B47] text-[#F4DA8C] font-semibold shadow-xs'
                    : 'border border-transparent text-[#C8B3D8] hover:bg-[#2C0C42] hover:text-white'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#E6C875]' : 'text-[#A68BC0]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-4 border-t border-[#461B63] pt-4">
        <div className="space-y-2.5 px-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            {isPro ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#D9B65B]/55 bg-gradient-to-r from-[#3D0F5C] to-[#591683] px-2 py-0.5 text-[11px] font-semibold text-[#F4DA8C]">
                <Crown className="h-3 w-3 shrink-0" />
                <span>
                  {quota?.plan === 'pro' ? 'Pro Active' : 'Pro Tokens'}
                </span>
              </span>
            ) : (
              <span className="font-semibold text-white">Free Tier</span>
            )}
            <span className="font-mono tabular-nums text-[#C8B3D8]">
              {isPro
                ? quota?.plan === 'pro'
                  ? 'Unlimited'
                  : `${quota?.tokenBalance ?? 0} tokens`
                : `${freeUsed}/${freeLimit} used`}
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#311048]">
            <div
              className={`h-full transition-all duration-200 ${
                isPro
                  ? 'bg-gradient-to-r from-[#C026D3] to-[#E6C875]'
                  : freeUsed >= freeLimit
                  ? 'bg-rose-400'
                  : 'bg-gradient-to-r from-[#C026D3] via-[#D946EF] to-[#E6C875]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <p className="text-xs leading-relaxed text-[#BFA9D1]">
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
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-3 py-2 text-xs font-bold text-[#1A0526] shadow-md shadow-[#D9B450]/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crown className="h-3.5 w-3.5 text-[#1A0526] shrink-0" />
              <span>Upgrade to Pro ($40/mo)</span>
            </button>
          )}
        </div>

        <div className="border-t border-[#461B63] pt-3 px-1 space-y-1.5">
          <div className="text-[11px] font-medium text-[#9E82B8]">
            Quota Guardrail Testing
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onDemoQuotaMode('exhaust_free')}
              className="flex items-center justify-center gap-1 rounded-md border border-[#512170] bg-[#26093A] px-2 py-1.5 text-[11px] font-medium text-[#E5D5F2] hover:bg-[#35104F] hover:border-[#D9B65B]/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Simulate 3/3 free cleans exhausted"
            >
              <ShieldAlert className="h-3 w-3 text-[#F5C451]" />
              <span>Hit Limit</span>
            </button>
            <button
              type="button"
              onClick={() => onDemoQuotaMode('reset_free')}
              className="flex items-center justify-center gap-1 rounded-md border border-[#512170] bg-[#26093A] px-2 py-1.5 text-[11px] font-medium text-[#E5D5F2] hover:bg-[#35104F] hover:border-[#D9B65B]/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Reset account to fresh Free tier (0/3 used)"
            >
              <RotateCcw className="h-3 w-3 text-[#C8B3D8]" />
              <span>Reset Free</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-[#0D0214]/75 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[80vw] h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  );
}
