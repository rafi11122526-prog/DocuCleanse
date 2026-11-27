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
      className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white px-6 py-8 sm:px-9 sm:py-10 shadow-sm"
    >
      <div className="relative z-10 max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
          <span className="text-blue-600">DocuCleanse by Rafi Digital Studio</span>
          <span aria-hidden="true" className="text-slate-300">·</span>
          <span>Automated Financial Data Hygiene</span>
        </div>

        <h1
          id="hero-headline"
          className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 leading-[1.15] [text-wrap:balance]"
        >
          Turn Messy Financial CSVs &amp; Excel Ledgers Into{' '}
          <span className="text-blue-600">Audit-Ready Executive Dashboards</span> in Seconds
        </h1>

        <p className="max-w-3xl text-sm sm:text-base leading-relaxed text-slate-600">
          Automated formula reconstruction, canonical ISO-8601 date standardization, and multi-currency
          isolation built for bookkeepers, controllers, and SMEs.
        </p>

        {/* Primary & Secondary Hero Actions */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onLoadSample65}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!isPro && <Lock className="h-3.5 w-3.5 text-blue-100 shrink-0" />}
            <span>Load Sample 65-Row Ledger</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onLoadFreeSample}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Try Free 10-Row Expenses Sample</span>
          </button>
        </div>

        {/* Institutional Trust Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-slate-100 pt-5 text-xs text-slate-600">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
            <span className="font-medium leading-snug">
              Ephemeral RAM Execution · Zero Disk Retention
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <Zap className="mt-0.5 h-4 w-4 text-blue-600 shrink-0" />
            <span className="font-medium leading-snug">
              SHA-256 Source Hash &amp; 100% Checksum Verification
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <BarChart3 className="mt-0.5 h-4 w-4 text-indigo-600 shrink-0" />
            <span className="font-medium leading-snug">
              Multi-Sheet XLSX &amp; Pre-Audit PDF Reports
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
