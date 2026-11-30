import { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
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
  onSelectAnomalyRow?: (rowIndex: number) => void;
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
  onSelectAnomalyRow,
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
      let c = t
        .replace(/\b(USD|EUR|GBP|CAD|AUD|JPY|CHF|NZD|SGD|HKD|PKR|INR)\b/gi, '')
        .replace(/(CA\$|AU\$|US\$|NZ\$|HK\$|S\$|C\$|A\$|Rs\.?)/gi, '')
        .replace(/[$€£¥₹\s()]/g, '');
      if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(c) || /^-?\d+,\d{1,2}$/.test(c)) {
        c = c.replace(/\./g, '').replace(',', '.');
      } else {
        c = c.replace(/,/g, '');
      }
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
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-medium text-slate-600">
            {complianceMeta.excludedCount > 0 ? 'Active Reconciled Rows' : 'Rows Processed'}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {complianceMeta.rowsCleaned}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {complianceMeta.excludedCount > 0
              ? `${complianceMeta.excludedCount} duplicate${complianceMeta.excludedCount > 1 ? 's' : ''} excluded · ${job.cleanedHeaders.length} cols`
              : `${job.cleanedHeaders.length} columns · ${(job.processingMs / 1000).toFixed(2)}s`}
          </div>
        </div>

        <div className="rounded-xl border border-blue-200 bg-white p-4 shadow-sm">
          <div className="text-xs font-semibold text-blue-700">
            Cells Normalized
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-blue-600">
            {job.cellDiffs.length}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Dates, currencies, phones &amp; casing
          </div>
        </div>

        <div className="rounded-xl border border-rose-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
            <span>Critical &amp; Financial Alerts</span>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-rose-600">
            {counts.critical}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Formulas, balances &amp; FX flags
          </div>
        </div>

        <div className="rounded-xl border border-amber-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            <span>Warnings &amp; Duplicates</span>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-amber-600">
            {counts.warning}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {counts.fixed} auto-repaired entries
          </div>
        </div>
      </div>

      {/* Institutional Audit Trail & Compliance Metadata */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-3">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            <span className="font-semibold text-slate-900 text-sm">
              Institutional Audit Trail &amp; Pre-Audit Compliance
            </span>
            <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
              ·
            </span>
            <span className="font-mono text-[11px] text-slate-500 truncate hidden sm:inline">
              Report {job.id}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-1.5">
              <FileCheck2
                className={`h-3.5 w-3.5 shrink-0 ${
                  complianceMeta.rowChecksumMatch
                    ? 'text-emerald-600'
                    : 'text-amber-600'
                }`}
              />
              <span
                className={`font-semibold ${
                  complianceMeta.rowChecksumMatch
                    ? 'text-emerald-700'
                    : 'text-amber-700'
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                title={
                  isPro
                    ? 'Download Pre-Audit Processing Report PDF'
                    : 'Locked on Free tier — Upgrade to Pro ($29/mo) to download Pre-Audit PDF reports'
                }
              >
                {isPro ? (
                  <FileSignature className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-blue-100 shrink-0" />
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {/* File Hash (SHA-256) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-500">
                File Hash (SHA-256)
              </span>
              {hasValidHash && (
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 transition-colors cursor-pointer"
                  title="Copy full SHA-256 signature"
                >
                  {copiedHash ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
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
              className="font-mono text-xs font-semibold text-slate-900 truncate tabular-nums"
              title={complianceMeta.fileHashSha256}
            >
              {hasValidHash
                ? `${complianceMeta.fileHashSha256.slice(0, 16)}…${complianceMeta.fileHashSha256.slice(-12)}`
                : complianceMeta.fileHashSha256}
            </div>
            <div className="text-[11px] text-slate-500">
              Cryptographic source integrity
            </div>
          </div>

          {/* Audit Timestamp (UTC) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="text-[11px] font-medium text-slate-500">
              Timestamp (UTC)
            </div>
            <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {formatDisplayUtc(complianceMeta.timestampUtc)}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {complianceMeta.detectedCurrencies.length > 0
                ? `ISO-4217: ${complianceMeta.detectedCurrencies.join(' · ')}`
                : 'Embedded in CSV, XLSX & PDF'}
            </div>
          </div>

          {/* Row Verification Checksum */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            <div className="text-[11px] font-medium text-slate-500">
              Row Verification Checksum
            </div>
            <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {complianceMeta.rowsIngested} Ingested / {complianceMeta.rowsCleaned}{' '}
              {complianceMeta.excludedCount > 0 ? 'Active' : 'Cleaned'}
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              Confidence: {complianceMeta.reconciliationConfidenceScore.toFixed(1)}% Cleaned
              {complianceMeta.excludedCount > 0 ? ` · ${complianceMeta.excludedCount} suppressed` : ''}
            </div>
          </div>

          {/* Reconciled Variance Tracker (Financial) OR Dataset Schema Profile (Non-Financial) */}
          <div className="px-5 py-3.5 space-y-1 min-w-0">
            {hasFinancialData ? (
              <>
                <div className="text-[11px] font-medium text-slate-500">
                  Reconciled Variance Tracker
                  {complianceMeta.detectedCurrencies.length > 1 && (
                    <span className="ml-1 text-amber-700 font-semibold">
                      (Unconverted Face Value)
                    </span>
                  )}
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {formatMoneyAmount(complianceMeta.inputSum, complianceMeta.detectedCurrencies)} →{' '}
                  {formatMoneyAmount(complianceMeta.outputSum, complianceMeta.detectedCurrencies)}
                </div>
                <div
                  className={`font-mono text-[11px] tabular-nums ${
                    Math.abs(complianceMeta.reconciledVariance) > 0.005
                      ? 'text-blue-700 font-semibold'
                      : 'text-emerald-700 font-semibold'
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
                <div className="text-[11px] font-medium text-slate-500">
                  Dataset Schema Profile
                </div>
                <div className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {job.cleanedHeaders.length} Columns · Non-Financial
                </div>
                <div className="text-[11px] text-slate-500">
                  Categorical &amp; operational fields only
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Executive Summary & Anomaly Audit List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-semibold text-slate-900 text-sm">
                Executive Anomaly Log
              </span>
              <span aria-hidden="true">·</span>
              <span className="capitalize font-medium text-blue-700">
                {job.documentCategory.replace('_', ' ')}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 max-w-3xl">
              {job.executiveSummary.replace(/#DIV\/O!/gi, '#DIV/0!')}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1 self-start sm:self-center shrink-0">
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
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  severityFilter === tab.id
                    ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAnomalies.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No anomalies match the selected filter.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-px bg-slate-200">
            {filteredAnomalies.map((anom) => {
              const isCritical = anom.severity === 'critical';
              const isWarning = anom.severity === 'warning';
              const safeCategory = anom.category.replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeExplanation = anom.explanation.replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeRaw = (anom.rawValue || '(empty)').replace(/#DIV\/O!/gi, '#DIV/0!');
              const safeFixed = (anom.suggestedOrFixedValue || '(empty)').replace(/#DIV\/O!/gi, '#DIV/0!');
              const rowMatch = anom.location.match(/\brow\s*(\d+)\b/i);
              const targetRowIdx =
                rowMatch && Number(rowMatch[1]) >= 1 && Number(rowMatch[1]) <= job.cleanedRows.length
                  ? Number(rowMatch[1]) - 1
                  : null;
              return (
                <div
                  key={anom.id}
                  onClick={
                    targetRowIdx !== null && onSelectAnomalyRow
                      ? () => onSelectAnomalyRow(targetRowIdx)
                      : undefined
                  }
                  className={`p-4 space-y-2 transition-colors ${
                    isCritical
                      ? 'bg-rose-50/35'
                      : isWarning
                      ? 'bg-amber-50/35'
                      : 'bg-white'
                  } ${
                    targetRowIdx !== null && onSelectAnomalyRow
                      ? 'cursor-pointer hover:bg-slate-50'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {isCritical ? (
                        <span className="flex items-center gap-1 font-semibold text-rose-600 whitespace-nowrap shrink-0">
                          <AlertCircle className="h-3.5 w-3.5" />
                          <span>Critical</span>
                        </span>
                      ) : isWarning ? (
                        <span className="flex items-center gap-1 font-semibold text-amber-700 whitespace-nowrap shrink-0">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          <span>Warning</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 font-semibold text-emerald-700 whitespace-nowrap shrink-0">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Auto-Fixed</span>
                        </span>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-semibold text-slate-900 truncate">
                        {safeCategory}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {anom.location}
                      </span>
                      {targetRowIdx !== null && onSelectAnomalyRow && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectAnomalyRow(targetRowIdx);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100 transition-colors whitespace-nowrap cursor-pointer"
                          title={`Jump to Row ${targetRowIdx + 1} in the audit table`}
                        >
                          <Crosshair className="h-2.5 w-2.5 shrink-0" />
                          <span>Locate</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-slate-600">
                    {safeExplanation}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[11px]">
                    <span className="rounded bg-slate-100 border border-slate-200 px-2 py-0.5 text-slate-500 line-through">
                      {safeRaw}
                    </span>
                    <span className="text-slate-400" aria-hidden="true">
                      →
                    </span>
                    <span
                      className={`rounded px-2 py-0.5 font-semibold ${
                        isCritical
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : isWarning
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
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
