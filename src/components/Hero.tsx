import { ArrowRight, BarChart3, FileSpreadsheet, Lock, Zap } from 'lucide-react';

interface HeroProps {
  isPro: boolean;
  onLoadSample65: () => void;
  onLoadFreeSample: () => void;
}

export function Hero({ isPro, onLoadSample65, onLoadFreeSample }: HeroProps) {
  return (
    <section
      aria-labelledby="hero-headline"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-8 sm:px-8 sm:py-10"
    >
      <div className="max-w-4xl space-y-5">
        <div className="text-xs font-semibold tracking-wide text-blue-600 dark:text-blue-400">
          DocuCleanse by Rafi Digital Studio · Automated Financial Data Hygiene
        </div>

        <h1
          id="hero-headline"
          className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.15] [text-wrap:balance]"
        >
          Turn Messy Financial CSVs &amp; Excel Ledgers Into Audit-Ready Executive Dashboards in Seconds
        </h1>

        <p className="max-w-3xl text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
          Automated formula reconstruction, canonical ISO-8601 date standardization, and multi-currency
          isolation built for bookkeepers, controllers, and SMEs.
        </p>

        {/* Primary & Secondary Hero Actions */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onLoadSample65}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!isPro && <Lock className="h-3.5 w-3.5 text-amber-200 shrink-0" />}
            <span>Load Sample 65-Row Ledger</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onLoadFreeSample}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>Try Free 10-Row Expenses Sample</span>
          </button>
        </div>

        {/* Institutional Trust Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-200 dark:border-slate-800 pt-5 text-xs text-slate-700 dark:text-slate-300">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="font-medium leading-snug">
              Ephemeral RAM Execution · Zero Disk Retention
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <Zap className="mt-0.5 h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <span className="font-medium leading-snug">
              SHA-256 Source Hash &amp; 100% Checksum Verification
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <BarChart3 className="mt-0.5 h-4 w-4 text-slate-700 dark:text-slate-300 shrink-0" />
            <span className="font-medium leading-snug">
              Multi-Sheet XLSX &amp; Pre-Audit PDF Reports
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
