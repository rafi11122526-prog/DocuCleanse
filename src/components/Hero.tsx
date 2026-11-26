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
      className="relative overflow-hidden rounded-2xl border border-[#D9B65B]/40 bg-gradient-to-br from-[#2B0A42] via-[#3A0E59] to-[#200632] px-6 py-8 sm:px-9 sm:py-10 shadow-xl shadow-[#0E0217]/50"
    >
      {/* Subtle luminous orchid ambient glow & geometric light lines inspired by reference */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-fuchsia-500/20 blur-3xl"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 900 320"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
      >
        <defs>
          <linearGradient id="orchidStreak" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#E879F9" stopOpacity="0.1" />
            <stop offset="55%" stopColor="#F0ABFC" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#E6C875" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <polyline
          points="540,10 735,98 830,18 920,105"
          fill="none"
          stroke="url(#orchidStreak)"
          strokeWidth="2"
        />
        <line
          x1="460"
          y1="265"
          x2="900"
          y2="145"
          stroke="url(#orchidStreak)"
          strokeWidth="1.25"
        />
      </svg>

      {/* Signature thin champagne-gold inner architectural border accent */}
      <div className="relative z-10 max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wider uppercase text-[#E6C875]">
          <span>DocuCleanse by Rafi Digital Studio</span>
          <span aria-hidden="true" className="text-[#8E4FB8]">·</span>
          <span className="font-serif normal-case tracking-normal text-sm text-[#F5E6B8]">
            Automated Financial Data Hygiene
          </span>
        </div>

        <h1
          id="hero-headline"
          className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-white leading-[1.15] [text-wrap:balance]"
        >
          Turn Messy Financial CSVs &amp; Excel Ledgers Into{' '}
          <span className="gold-shimmer-text">Audit-Ready Executive Dashboards</span> in Seconds
        </h1>

        <p className="max-w-3xl text-sm sm:text-base leading-relaxed text-[#D8C5E8]">
          Automated formula reconstruction, canonical ISO-8601 date standardization, and multi-currency
          isolation built for bookkeepers, controllers, and SMEs.
        </p>

        {/* Primary & Secondary Hero Actions */}
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onLoadSample65}
            className="inline-flex items-center gap-2 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-5 py-2.5 text-xs sm:text-sm font-bold text-[#1A0526] shadow-md shadow-[#D9B450]/25 transition-all whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!isPro && <Lock className="h-3.5 w-3.5 text-[#3B0D58] shrink-0" />}
            <span>Load Sample 65-Row Ledger</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={onLoadFreeSample}
            className="inline-flex items-center gap-2 rounded-lg border border-[#D9B65B]/45 bg-[#240738]/80 px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#FBF7FF] hover:bg-[#381054] hover:border-[#E6C875] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4 text-[#E6C875] shrink-0" />
            <span>Try Free 10-Row Expenses Sample</span>
          </button>
        </div>

        {/* Institutional Trust Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 border-t border-[#D9B65B]/25 pt-5 text-xs text-[#E4D5F2]">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
            <span className="font-medium leading-snug">
              Ephemeral RAM Execution · Zero Disk Retention
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <Zap className="mt-0.5 h-4 w-4 text-[#E6C875] shrink-0" />
            <span className="font-medium leading-snug">
              SHA-256 Source Hash &amp; 100% Checksum Verification
            </span>
          </div>

          <div className="flex items-start gap-2.5">
            <BarChart3 className="mt-0.5 h-4 w-4 text-fuchsia-400 shrink-0" />
            <span className="font-medium leading-snug">
              Multi-Sheet XLSX &amp; Pre-Audit PDF Reports
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
