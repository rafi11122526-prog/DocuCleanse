import { useRef } from 'react';
import { ChevronRight, Crown, Loader2, Menu, Plus, ShieldCheck, Upload } from 'lucide-react';
import type { QuotaSnapshot } from '../types';
import type { ActiveTab } from './Sidebar';

interface TopBarProps {
  activeTab: ActiveTab;
  activeFileName?: string;
  quota: QuotaSnapshot | null;
  isPro: boolean;
  isProcessing?: boolean;
  onNewUpload: () => void;
  onUploadFile?: (file: File) => void;
  onOpenPaywall: (reason: string) => void;
  onOpenSecurityBrief: () => void;
  onOpenMobileNav: () => void;
}

export function TopBar({
  activeTab,
  activeFileName,
  quota,
  isPro,
  isProcessing = false,
  onNewUpload,
  onUploadFile,
  onOpenPaywall,
  onOpenSecurityBrief,
  onOpenMobileNav,
}: TopBarProps) {
  const quickFileInputRef = useRef<HTMLInputElement | null>(null);

  const sectionName =
    activeTab === 'workspace'
      ? 'Workspace'
      : activeTab === 'history'
      ? 'Audit History'
      : 'Plans & Webhooks';

  const isOnCleanUploadScreen = activeTab === 'workspace' && !activeFileName;

  const handleCleanButtonClick = () => {
    if (isProcessing) return;
    if (isOnCleanUploadScreen && onUploadFile) {
      quickFileInputRef.current?.click();
      return;
    }
    onNewUpload();
  };

  return (
    <header className="shrink-0 border-b border-slate-200 bg-white">
      <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileNav}
            className="lg:hidden rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            aria-label="Open navigation"
          >
            <Menu className="h-5 w-5" />
          </button>

          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
              DocuCleanse <span className="text-slate-300 font-normal">|</span>{' '}
              <span className="text-slate-600 font-semibold">Rafi Digital Studio</span>
            </span>
            <span className="hidden md:inline text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="hidden md:inline text-xs font-medium text-slate-600 whitespace-nowrap shrink-0">
              {sectionName}
            </span>
            {activeTab === 'workspace' && activeFileName && (
              <>
                <span className="hidden xl:inline text-slate-300" aria-hidden="true">
                  /
                </span>
                <span className="hidden xl:inline truncate max-w-xs font-mono text-xs text-slate-900 font-medium">
                  {activeFileName}
                </span>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          {isPro ? (
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow-xs whitespace-nowrap shrink-0">
              <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span>
                {quota?.plan === 'pro'
                  ? 'DocuCleanse Pro'
                  : `Pro Tokens (${quota?.tokenBalance ?? 0})`}
              </span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() =>
                onOpenPaywall(
                  'Upgrade to DocuCleanse Pro ($40/mo) for unlimited rows, multi-tab XLSX workbooks, and Pre-Audit PDF reports.'
                )
              }
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 hover:from-violet-800 hover:to-indigo-900 px-3 py-1.5 text-xs font-semibold text-amber-300 shadow-xs transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crown className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span>Free Tier · Upgrade Pro</span>
            </button>
          )}

          <input
            ref={quickFileInputRef}
            type="file"
            accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file && onUploadFile) {
                onUploadFile(file);
              }
              e.target.value = '';
            }}
          />

          <button
            type="button"
            disabled={isProcessing}
            onClick={handleCleanButtonClick}
            className="group relative inline-flex h-9 items-center gap-2 overflow-hidden rounded-lg bg-blue-600 hover:bg-blue-700 px-4 text-xs font-semibold text-white shadow-xs transition-all duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-75 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isProcessing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : activeFileName ? (
              <Plus className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90 shrink-0" />
            ) : (
              <Upload className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 shrink-0" />
            )}
            <span>
              {isProcessing
                ? 'Cleaning...'
                : activeFileName
                ? 'Clean New File'
                : 'Clean File'}
            </span>
          </button>
        </div>
      </div>

      {/* Interactive Enterprise Compliance & Zero-Retention Security Strip */}
      <div className="border-t border-slate-100 bg-slate-50 px-4 sm:px-6 py-1.5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onOpenSecurityBrief}
            className="group flex items-center gap-2 text-left text-[11px] text-slate-600 hover:text-slate-900 transition-colors min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded cursor-pointer"
            aria-label="Open Security and Compliance Brief"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">
              <span className="font-semibold text-slate-900 group-hover:text-blue-700 transition-colors">
                Enterprise Privacy Shield:
              </span>{' '}
              Ephemeral RAM Processing · Zero Permanent Data Storage · GDPR &amp; Pre-Audit Ready
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSecurityBrief}
            className="hidden sm:inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Security &amp; Compliance Brief</span>
            <ChevronRight className="h-3 w-3 shrink-0" />
          </button>
        </div>
      </div>
    </header>
  );
}
