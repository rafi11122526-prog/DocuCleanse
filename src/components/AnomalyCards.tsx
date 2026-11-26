import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  FileSignature,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import type { AnomalySeverity, CleanJob } from '../types';

interface AnomalyCardsProps {
  job: CleanJob;
  isPro?: boolean;
  onExport?: (jobId: string, format: 'csv' | 'xlsx' | 'pdf' | 'certificate') => void;
  exportingFormat?: string | null;
  excludedRowIndices?: Set<number>;
}

function currencyCodeToPrefix(code: string): string {
  switch (code.toUpperCase()) {
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'USD':
      return '$';
    case 'JPY':
      return '¥';
    case 'INR':
      return '₹';
    default:
      return code.toUpperCase();
  }
}

function formatMoneyAmount(value: number, currencies: string[] = []): string {
  const safeVal = Number.isFinite(value) ? value : 0;
  const sign = safeVal < 0 ? '-' : '';
  const formatted = Math.abs(safeVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (currencies.length === 1) {
    const prefix = currencyCodeToPrefix(currencies[0]);
    return prefix.length === 1 ? `${sign}${prefix}${formatted}` : `${sign}${prefix} ${formatted}`;
  }
  return `${sign}${formatted}`;
}

function formatDisplayUtc(value: string): string {
  if (value.endsWith(' UTC')) return value;
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return `${value} UTC`;
  return `${dt.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
}

export function AnomalyCards({
  job,
  isPro = false,
  onExport,
  exportingFormat,
  excludedRowIndices,
}: AnomalyCardsProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | AnomalySeverity>('all');
  const [copiedHash, setCopiedHash] = useState(false);

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let fixed = 0;
    for (const a of job.anomalies) {
      if (a.severity === 'critical') critical++;
      else if (a.severity === 'warning') warning++;
      else fixed++;
    }
    return { critical, warning, fixed };
  }, [job.anomalies]);

  const filteredAnomalies = useMemo(() => {
    if (severityFilter === 'all') return job.anomalies;
    return job.anomalies.filter((a) => a.severity === severityFilter);
  }, [job.anomalies, severityFilter]);

  const complianceMeta = useMemo(() => {
    const excludedCount = excludedRowIndices?.size ?? 0;
    const activeHeaders = job.cleanedHeaders.filter((h) => h !== 'raw_amount');
    const activeRows =
      excludedCount > 0
        ? job.cleanedRows.filter((_, idx) => !excludedRowIndices?.has(idx))
        : job.cleanedRows;
    const totalCells = Math.max(1, activeRows.length * Math.max(1, activeHeaders.length));
    const unresolvedErrors = activeRows.reduce(
      (acc, row) =>
        acc +
        activeHeaders.filter((h) => /^\[ERROR:/i.test(String(row[h] ?? '').trim())).length,
      0
    );
    const computedConfidence =
      unresolvedErrors === 0
        ? 100.0
        : Number(
            Math.max(0, Math.min(100, ((totalCells - unresolvedErrors) / totalCells) * 100)).toFixed(1)
          );

    const parseNum = (val: string | undefined): number | null => {
      if (!val) return null;
      const t = val.trim();
      if (!t || t.startsWith('=') || t.startsWith('[ERROR') || t === '[MISSING]' || t.endsWith('%')) {
        return null;
      }
      const neg = /^\(.*\)$/.test(t);
      const c = t
        .replace(/\b(USD|EUR|GBP|CAD|AUD|JPY|CHF|NZD|SGD|HKD|PKR|INR)\b/gi, '')
        .replace(/(CA\$|AU\$|US\$|NZ\$|HK\$|S\$|C\$|A\$|Rs\.?)/gi, '')
        .replace(/[$,€£¥₹\s()]/g, '');
      if (!/^-?\d+(\.\d+)?$/.test(c)) return null;
      const n = Number(c);
      return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : null;
    };

    const totalCol =
      job.cleanedHeaders.find((h) => h === 'normalized_amount') ||
      job.cleanedHeaders.find(
        (h) =>
          /(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|mrr|balance)/i.test(h) &&
          !/raw_amount|unit[\s_-]?price|tax|rate/i.test(h)
      ) ||
      '';
    const rawTotalCol =
      job.rawHeaders.find(
        (h) =>
          /(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|mrr|balance)/i.test(h) &&
          !/unit[\s_-]?price|tax|rate/i.test(h)
      ) || '';
    const qtyCol = job.cleanedHeaders.find((h) => /\b(qty|quantity|units)\b|qty_sold/i.test(h)) || '';
    const priceCol =
      job.cleanedHeaders.find(
        (h) => /\b(unit[\s_-]?price|unit[\s_-]?cost|price)\b/i.test(h) && !/total|tax|rate/i.test(h)
      ) || '';

    let inSum = 0;
    let outSum = 0;
    for (let i = 0; i < job.cleanedRows.length; i++) {
      const cRow = job.cleanedRows[i] || {};
      const rRow = job.rawRows[i] || {};
      if (rawTotalCol) {
        const rn = parseNum(rRow[rawTotalCol]);
        if (rn !== null) inSum += rn;
      }
      if (excludedRowIndices?.has(i)) continue;
      let cn = totalCol ? parseNum(cRow[totalCol]) : null;
      if (cn === null && qtyCol && priceCol) {
        const q = parseNum(cRow[qtyCol]);
        const p = parseNum(cRow[priceCol]);
        if (q !== null && p !== null) cn = Number((q * p).toFixed(2));
      }
      if (cn !== null) outSum += cn;
    }

    if (job.auditMetadata) {
      const stored = job.auditMetadata.reconciliationConfidenceScore;
      const syncedScore =
        unresolvedErrors === 0
          ? 100.0
          : stored !== undefined && Math.abs(stored - computedConfidence) <= 1.0
          ? stored
          : computedConfidence;
      const resolvedOutputSum =
        excludedCount > 0 ? Number(outSum.toFixed(2)) : job.auditMetadata.outputSum;
      const resolvedVariance =
        excludedCount > 0
          ? Number((resolvedOutputSum - job.auditMetadata.inputSum).toFixed(2))
          : job.auditMetadata.reconciledVariance;
      return {
        ...job.auditMetadata,
        rowsCleaned: excludedCount > 0 ? activeRows.length : job.auditMetadata.rowsCleaned,
        excludedCount,
        outputSum: resolvedOutputSum,
        reconciledVariance: resolvedVariance,
        reconciliationConfidenceScore: syncedScore,
      };
    }

    const fallbackUtc =
      (job.createdAt ? new Date(job.createdAt) : new Date())
        .toISOString()
        .replace('T', ' ')
        .slice(0, 19) + ' UTC';
    return {
      fileHashSha256: 'Legacy job record (re-clean to compute SHA-256 signature)',
      timestampUtc: fallbackUtc,
      rowsIngested: job.rawRows.length || job.rowCount,
      rowsCleaned: activeRows.length,
      excludedCount,
      rowChecksumMatch: excludedCount > 0 ? true : (job.rawRows.length || job.rowCount) === activeRows.length,
      inputSum: Number(inSum.toFixed(2)),
      outputSum: Number(outSum.toFixed(2)),
      reconciledVariance: Number((outSum - inSum).toFixed(2)),
      primaryAmountColumn: totalCol || null,
      detectedCurrencies: [] as string[],
      leakageRecoveredValue: 0,
      reconciliationConfidenceScore: computedConfidence,
    };
  }, [job, excludedRowIndices]);

  const hasFinancialData = useMemo(() => {
    if (complianceMeta.primaryAmountColumn) return true;
    const hasCurrencyMapping = job.schemaMappings.some((m) => m.detectedType === 'currency');
    if (hasCurrencyMapping) return true;
    return job.cleanedHeaders.some(
      (h) =>
        /(normalized_amount|total[\s_-]?amount|line[\s_-]?total|\bamount\b|\bprice\b|revenue|mrr|balance|cost)/i.test(
          h
        ) && !/tax[\s_-]?rate|\brate\b|pct|percent/i.test(h)
    );
  }, [complianceMeta.primaryAmountColumn, job.schemaMappings, job.cleanedHeaders]);

  const hasValidHash = /^[a-f0-9]{64}$/i.test(complianceMeta.fileHashSha256);

  const handleCopyHash = async () => {
    if (!hasValidHash) return;
    try {
      await navigator.clipboard.writeText(complianceMeta.fileHashSha256);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <section className="space-y-4">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 p-4 shadow-sm">
          <div className="text-xs font-medium text-[#C8B3D8]">
            {complianceMeta.excludedCount > 0 ? 'Active Reconciled Rows' : 'Rows Processed'}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {complianceMeta.rowsCleaned}
          </div>
          <div className="mt-1 text-xs text-[#A98DC2] tabular-nums">
            {complianceMeta.excludedCount > 0
              ? `${complianceMeta.excludedCount} duplicate${complianceMeta.excludedCount > 1 ? 's' : ''} excluded · ${job.cleanedHeaders.length} cols`
              : `${job.cleanedHeaders.length} columns · ${(job.processingMs / 1000).toFixed(2)}s`}
          </div>
        </div>

        <div className="rounded-xl border border-[#D9B65B]/40 bg-[#220833]/95 p-4 shadow-sm">
          <div className="text-xs font-medium text-[#E6C875]">
            Cells Normalized
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F4DA8C]">
            {job.cellDiffs.length}
          </div>
          <div className="mt-1 text-xs text-[#C8B3D8]">
            Dates, currencies, phones &amp; casing
          </div>
        </div>

        <div className="rounded-xl border border-rose-400/35 bg-[#260836]/95 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
            <span>Critical &amp; Financial Alerts</span>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-rose-400">
            {counts.critical}
          </div>
          <div className="mt-1 text-xs text-[#C8B3D8]">
            Formulas, balances &amp; FX flags
          </div>
        </div>

        <div className="rounded-xl border border-amber-400/35 bg-[#260936]/95 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5C451]">
            <AlertTriangle className="h-3.5 w-3.5 text-[#F5C451]" />
            <span>Warnings &amp; Duplicates</span>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[#F5C451]">
            {counts.warning}
          </div>
          <div className="mt-1 text-xs text-[#C8B3D8] tabular-nums">
            {counts.fixed} auto-repaired entries
          </div>
        </div>
      </div>

      {/* Institutional Audit Trail & Compliance Metadata */}
      <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#461B63] px-5 py-3">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span className="font-semibold text-white text-sm">
              Institutional Audit Trail &amp; Pre-Audit Compliance
            </span>
            <span className="text-[#6A388C] hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] text-[#BFA9D1] truncate hidden sm:inline">
              Report {job.id}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <FileCheck2
                className={`h-3.5 w-3.5 shrink-0 ${
                  complianceMeta.rowChecksumMatch
                    ? 'text-emerald-400'
                    : 'text-[#F5C451]'
                }`}
              />
              <span
                className={`font-medium ${
                  complianceMeta.rowChecksumMatch
                    ? 'text-emerald-300'
                    : 'text-[#F5C451]'
                }`}
              >
                {complianceMeta.rowChecksumMatch
                  ? 'Row Checksum Verified'
                  : 'Row Count Variance Flagged'}
              </span>
            </div>

            {onExport && (
              <button
                type="button"
                disabled={exportingFormat !== null && exportingFormat !== undefined}
                onClick={() => onExport(job.id, 'certificate')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-3 py-1.5 text-xs font-bold text-[#1A0526] transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                title={
                  isPro
                    ? 'Download Pre-Audit Processing Report PDF'
                    : 'Locked on Free tier — Upgrade to Pro ($40/mo) to download Pre-Audit PDF reports'
                }
              >
                {isPro ? (
                  <FileSignature className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-[#3B0D58] shrink-0" />
                )}
                <span>
                  {exportingFormat === 'certificate'
                    ? 'Generating Report PDF...'
                    : 'Download Pre-Audit Processing Report'}
                </span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#461B63]">
          {/* File Hash (SHA-256) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#BFA9D1]">
                File Hash (SHA-256)
              </span>
              {hasValidHash && (
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E6C875] hover:text-white transition-colors cursor-pointer"
                  title="Copy full SHA-256 signature"
                >
                  {copiedHash ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>
            <div
              className="font-mono text-xs text-white truncate tabular-nums"
              title={complianceMeta.fileHashSha256}
            >
              {hasValidHash
                ? `${complianceMeta.fileHashSha256.slice(0, 16)}…${complianceMeta.fileHashSha256.slice(-12)}`
                : complianceMeta.fileHashSha256}
            </div>
            <div className="text-[11px] text-[#9F84B8]">
              Cryptographic source integrity
            </div>
          </div>

          {/* Audit Timestamp (UTC) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="text-[11px] font-medium text-[#BFA9D1]">
              Timestamp (UTC)
            </div>
            <div className="font-mono text-xs font-medium text-white tabular-nums">
              {formatDisplayUtc(complianceMeta.timestampUtc)}
            </div>
            <div className="text-[11px] text-[#9F84B8] truncate">
              {complianceMeta.detectedCurrencies.length > 0
                ? `ISO-4217: ${complianceMeta.detectedCurrencies.join(' · ')}`
                : 'Embedded in CSV, XLSX & PDF'}
            </div>
          </div>

          {/* Row Verification Checksum */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="text-[11px] font-medium text-[#BFA9D1]">
              Row Verification Checksum
            </div>
            <div className="font-mono text-xs font-medium text-white tabular-nums">
              {complianceMeta.rowsIngested} Ingested / {complianceMeta.rowsCleaned}{' '}
              {complianceMeta.excludedCount > 0 ? 'Active' : 'Cleaned'}
            </div>
            <div className="text-[11px] text-[#9F84B8] tabular-nums">
              Confidence: {complianceMeta.reconciliationConfidenceScore.toFixed(1)}% Cleaned
              {complianceMeta.excludedCount > 0 ? ` · ${complianceMeta.excludedCount} suppressed` : ''}
            </div>
          </div>

          {/* Reconciled Variance Tracker (Financial) OR Dataset Schema Profile (Non-Financial) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            {hasFinancialData ? (
              <>
                <div className="text-[11px] font-medium text-[#BFA9D1]">
                  Reconciled Variance Tracker
                  {complianceMeta.detectedCurrencies.length > 1 && (
                    <span className="ml-1 text-[#F5C451] font-semibold">
                      (Unconverted Face Value)
                    </span>
                  )}
                </div>
                <div className="font-mono text-xs font-medium text-white tabular-nums">
                  {formatMoneyAmount(complianceMeta.inputSum, complianceMeta.detectedCurrencies)} →{' '}
                  {formatMoneyAmount(complianceMeta.outputSum, complianceMeta.detectedCurrencies)}
                </div>
                <div
                  className={`font-mono text-[11px] tabular-nums ${
                    Math.abs(complianceMeta.reconciledVariance) > 0.005
                      ? 'text-[#F4DA8C] font-medium'
                      : 'text-emerald-400'
                  }`}
                >
                  Net delta: {complianceMeta.reconciledVariance >= 0 ? '+' : ''}
                  {formatMoneyAmount(
                    complianceMeta.reconciledVariance,
                    complianceMeta.detectedCurrencies
                  )}
                  {complianceMeta.primaryAmountColumn
                    ? ` (${complianceMeta.primaryAmountColumn})`
                    : ''}
                </div>
              </>
            ) : (
              <>
                <div className="text-[11px] font-medium text-[#BFA9D1]">
                  Dataset Schema Profile
                </div>
                <div className="font-mono text-xs font-medium text-white tabular-nums">
                  {job.cleanedHeaders.length} Columns · Non-Financial
                </div>
                <div className="text-[11px] text-[#9F84B8]">
                  Categorical &amp; operational fields only
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Executive Summary & Anomaly Audit List */}
      <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-hidden shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#461B63] px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#BFA9D1]">
              <span className="font-semibold text-white text-sm">
                Executive Anomaly Log
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize text-[#E6C875]">{job.documentCategory.replace('_', ' ')}</span>
            </div>
            <p className="text-xs leading-relaxed text-[#C8B3D8] max-w-3xl">
              {job.executiveSummary.replace(/#DIV\/O!/gi, '#DIV/0!')}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1 self-start sm:self-center shrink-0">
            {(
              [
                { id: 'all', label: `All (${job.anomalies.length})` },
                { id: 'critical', label: `Critical (${counts.critical})` },
                { id: 'warning', label: `Warnings (${counts.warning})` },
                { id: 'fixed', label: `Fixed (${counts.fixed})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSeverityFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  severityFilter === tab.id
                    ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                    : 'text-[#C8B3D8] hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAnomalies.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-[#BFA9D1]">
            No anomalies match the selected filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-[#461B63]">
            {filteredAnomalies.map((anom) => {
              const isCritical = anom.severity === 'critical';
              const isWarning = anom.severity === 'warning';
              const safeCategory = anom.category.replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeExplanation = anom.explanation.replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeRaw = (anom.rawValue || '(empty)').replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeFixed = (anom.suggestedOrFixedValue || '(empty)').replace(/#DIV\/O!/gi, '#DIV/0!');
              return (
                <div
                  key={anom.id}
                  className={`p-4 space-y-2 ${
                    isCritical
                      ? 'bg-[#2C0936]'
                      : isWarning
                      ? 'bg-[#290B3A]'
                      : 'bg-[#210732]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {isCritical ? (
                        <span className="flex items-center gap-1 font-semibold text-rose-400 whitespace-nowrap shrink-0">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Critical</span>
                        </span>
                      ) : isWarning ? (
                        <span className="flex items-center gap-1 font-semibold text-[#F5C451] whitespace-nowrap shrink-0">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Warning</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 font-semibold text-emerald-400 whitespace-nowrap shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Auto-Fixed</span>
                        </span>
                      )}
                      <span className="text-[#6A388C]" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-medium text-white truncate">
                        {safeCategory}
                      </span>
                    </div>

                    <span className="font-mono text-[11px] text-[#BFA9D1] whitespace-nowrap shrink-0">
                      {anom.location}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-[#C8B3D8]">
                    {safeExplanation}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px]">
                    <span className="rounded bg-[#160422] border border-[#461B63] px-2 py-0.5 text-[#BFA9D1] line-through">
                      {safeRaw}
                    </span>
                    <span className="text-[#9B80B3]" aria-hidden="true">
                      →
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-semibold ${
                        isCritical
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                          : isWarning
                          ? 'bg-amber-400/15 text-[#F5C451] border border-amber-400/30'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                      }`}
                    >
                      {safeFixed}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
