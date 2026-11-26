import { useMemo, useState, type MouseEvent } from 'react';
import {
  ArrowRight,
  CopyCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Search,
} from 'lucide-react';
import type { CellDiff, CleanJob, QuotaSnapshot } from '../types';

interface DataComparisonTableProps {
  job: CleanJob;
  quota: QuotaSnapshot | null;
  isPro: boolean;
  onExport: (jobId: string, format: 'csv' | 'xlsx' | 'pdf') => void;
  exportingFormat: string | null;
  excludedRowIndices?: Set<number>;
  onToggleExcludeRow?: (rowIndex: number) => void;
  onSetExcludedRows?: (indices: number[]) => void;
}

type TableViewMode = 'split' | 'cleaned' | 'schema';

interface FloatingTooltipState {
  x: number;
  y: number;
  placeBelow: boolean;
  label: string;
  rawValue?: string;
  cleanedValue?: string;
}

const PLACEHOLDER_EMPTY_TEXT_REGEX = /^(empty|null|undefined|n\/a|\(empty\))$/i;

function normalizeDisplayCell(header: string, value: string | undefined): string {
  const str = String(value ?? '');
  const trimmed = str.trim();
  const lower = header.toLowerCase();
  if (
    lower !== 'currency_code' &&
    lower !== 'raw_amount' &&
    PLACEHOLDER_EMPTY_TEXT_REGEX.test(trimmed)
  ) {
    return '';
  }
  return str;
}

export function DataComparisonTable({
  job,
  quota,
  isPro,
  onExport,
  exportingFormat,
  excludedRowIndices,
  onToggleExcludeRow,
  onSetExcludedRows,
}: DataComparisonTableProps) {
  const [viewMode, setViewMode] = useState<TableViewMode>('split');
  const [searchQuery, setSearchQuery] = useState('');
  const [onlyModifiedRows, setOnlyModifiedRows] = useState(false);
  const [localExcluded, setLocalExcluded] = useState<Set<number>>(() => new Set());
  const [page, setPage] = useState(1);
  const [hoveredTip, setHoveredTip] = useState<FloatingTooltipState | null>(null);
  const PAGE_SIZE = 100;

  const activeExcluded = excludedRowIndices ?? localExcluded;

  const handleToggleRowExclude = (rowIndex: number) => {
    if (onToggleExcludeRow) {
      onToggleExcludeRow(rowIndex);
      return;
    }
    setLocalExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const handleSetAllDuplicatesExcluded = (excludeAll: boolean, duplicateIndices: number[]) => {
    if (onSetExcludedRows) {
      onSetExcludedRows(excludeAll ? duplicateIndices : []);
      return;
    }
    setLocalExcluded(excludeAll ? new Set(duplicateIndices) : new Set());
  };

  const proExportsUnlocked = isPro;
  const freeQuotaExhausted =
    !proExportsUnlocked &&
    (quota?.freeCleansUsedThisMonth ?? 0) >= (quota?.freeCleansLimit ?? 3);

  const diffLookup = useMemo(() => {
    const map = new Map<string, CellDiff>();
    for (const d of job.cellDiffs) {
      map.set(`${d.rowIndex}:${d.column}`, d);
    }
    return map;
  }, [job.cellDiffs]);

  const modifiedRowIndices = useMemo(() => {
    return new Set(job.cellDiffs.map((d) => d.rowIndex));
  }, [job.cellDiffs]);

  // Detect duplicate ingest rows reliably (matching primary columns excluding free-text notes/comments + anomaly log)
  const { duplicateRowMap, duplicateOriginRows } = useMemo(() => {
    const dupMap = new Map<number, number>(); // duplicate rowIndex -> original rowIndex
    const origins = new Set<number>();

    const keyHeaders = job.cleanedHeaders
      .filter(
        (h) =>
          h !== 'raw_amount' &&
          !/(note|memo|comment|remark|desc)/i.test(h)
      )
      .slice(0, 4);

    const seen = new Map<string, number>();
    for (let i = 0; i < job.cleanedRows.length; i++) {
      const row = job.cleanedRows[i] || {};
      const parts = keyHeaders.map((h) => String(row[h] ?? '').trim().toLowerCase());
      if (parts.filter(Boolean).length >= 2) {
        const sig = parts.join('|');
        const firstIdx = seen.get(sig);
        if (firstIdx !== undefined) {
          dupMap.set(i, firstIdx);
          origins.add(firstIdx);
        } else {
          seen.set(sig, i);
        }
      }
    }

    // Also pick up any explicit duplicate anomalies from backend audit log
    for (const anom of job.anomalies) {
      if (!/duplicate/i.test(`${anom.category} ${anom.explanation}`)) continue;
      const match = anom.location.match(/\brow\s*(\d+)\b/i);
      if (match) {
        const idx = Number(match[1]) - 1;
        if (idx >= 0 && idx < job.cleanedRows.length && !dupMap.has(idx)) {
          dupMap.set(idx, Math.max(0, idx - 1));
          origins.add(Math.max(0, idx - 1));
        }
      }
    }

    return { duplicateRowMap: dupMap, duplicateOriginRows: origins };
  }, [job.cleanedHeaders, job.cleanedRows, job.anomalies]);

  const duplicateIndices = useMemo(
    () => Array.from(duplicateRowMap.keys()),
    [duplicateRowMap]
  );
  const duplicateCount = duplicateIndices.length;
  const excludedDuplicateCount = useMemo(
    () => duplicateIndices.filter((idx) => activeExcluded.has(idx)).length,
    [duplicateIndices, activeExcluded]
  );
  const allDuplicatesExcluded =
    duplicateCount > 0 && excludedDuplicateCount === duplicateCount;

  const filteredRowIndices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const indices: number[] = [];

    for (let i = 0; i < job.cleanedRows.length; i++) {
      if (onlyModifiedRows && !modifiedRowIndices.has(i)) continue;

      if (q) {
        const rawValues = Object.values(job.rawRows[i] || {}).join(' ').toLowerCase();
        const cleanValues = Object.values(job.cleanedRows[i] || {}).join(' ').toLowerCase();
        if (!rawValues.includes(q) && !cleanValues.includes(q)) continue;
      }

      indices.push(i);
    }
    return indices;
  }, [
    job.cleanedRows,
    job.rawRows,
    modifiedRowIndices,
    onlyModifiedRows,
    searchQuery,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRowIndices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRowIndices = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRowIndices.slice(start, start + PAGE_SIZE);
  }, [filteredRowIndices, safePage]);

  const showCellTooltip = (
    e: MouseEvent<HTMLTableCellElement>,
    payload: { label: string; rawValue?: string; cleanedValue?: string }
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const clampedX = Math.max(140, Math.min(viewportWidth - 140, rect.left + rect.width / 2));
    const placeBelow = rect.top < 88;
    setHoveredTip({
      x: clampedX,
      y: placeBelow ? rect.bottom + 6 : rect.top - 6,
      placeBelow,
      ...payload,
    });
  };

  return (
    <section className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      {/* Positioned Floating Diff Tooltip (never obstructs adjacent rows or clips inside overflow containers) */}
      {hoveredTip && (
        <div
          role="tooltip"
          style={{
            left: `${hoveredTip.x}px`,
            top: `${hoveredTip.y}px`,
            transform: hoveredTip.placeBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
          }}
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-slate-700 bg-slate-900/95 px-3 py-2 text-[11px] leading-snug text-slate-100 shadow-xl backdrop-blur-xs"
        >
          {hoveredTip.rawValue !== undefined && hoveredTip.cleanedValue !== undefined ? (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                {hoveredTip.label}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono break-all">
                <span className="text-amber-300 line-through">
                  {hoveredTip.rawValue || '—'}
                </span>
                <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                <span className="font-semibold text-emerald-300">
                  {hoveredTip.cleanedValue || '—'}
                </span>
              </div>
            </div>
          ) : (
            <div className="font-mono break-words text-slate-100">{hoveredTip.label}</div>
          )}
        </div>
      )}

      {/* Toolbar Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'split', label: 'Side-by-Side (Raw vs. Cleaned)' },
                { id: 'cleaned', label: 'Cleaned Output' },
                { id: 'schema', label: `Schema Map (${job.schemaMappings.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setViewMode(tab.id);
                  setHoveredTip(null);
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  viewMode === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode !== 'schema' && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter rows..."
                  className="h-8 w-44 sm:w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 pl-8 pr-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={onlyModifiedRows}
                  onChange={(e) => {
                    setOnlyModifiedRows(e.target.checked);
                    setPage(1);
                  }}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span>Modified rows only ({modifiedRowIndices.size})</span>
              </label>

              {duplicateCount > 0 && (
                <label className="flex items-center gap-1.5 rounded-md border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-2.5 py-1 text-xs font-medium text-amber-800 dark:text-amber-300 cursor-pointer select-none whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={allDuplicatesExcluded}
                    onChange={(e) => {
                      handleSetAllDuplicatesExcluded(e.target.checked, duplicateIndices);
                    }}
                    className="h-3.5 w-3.5 rounded border-amber-400 text-amber-600 focus:ring-amber-600"
                  />
                  <CopyCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {excludedDuplicateCount > 0
                      ? `Excluding ${excludedDuplicateCount}/${duplicateCount} Duplicate${duplicateCount > 1 ? 's' : ''} from Export`
                      : `Exclude All Duplicates (${duplicateCount})`}
                  </span>
                </label>
              )}
            </>
          )}
        </div>

        {/* Export Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExport(job.id, 'csv')}
            className="flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {freeQuotaExhausted ? (
              <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>{exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExport(job.id, 'xlsx')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              proExportsUnlocked
                ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:border-blue-500'
            }`}
          >
            {proExportsUnlocked ? (
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            )}
            <span>{exportingFormat === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExport(job.id, 'pdf')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              proExportsUnlocked
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700'
            }`}
          >
            {proExportsUnlocked ? (
              <FileText className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-amber-300" />
            )}
            <span>{exportingFormat === 'pdf' ? 'Rendering PDF...' : 'Pre-Audit PDF'}</span>
          </button>
        </div>
      </div>

      {/* View 1: Schema Mapping Table */}
      {viewMode === 'schema' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">Raw Header</th>
                <th className="py-2.5 px-4">Normalized Column</th>
                <th className="py-2.5 px-4">Inferred Type</th>
                <th className="py-2.5 px-4">Normalization Rule Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {job.schemaMappings.map((mapping, idx) => (
                <tr key={`${mapping.rawHeader}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                    {mapping.rawHeader}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400">
                    {mapping.normalizedHeader}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                    {mapping.detectedType}
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    {mapping.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* View 2: Side-by-Side (Raw vs. Cleaned) */}
      {viewMode === 'split' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
          {/* Left Pane: Raw Input */}
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
              <span>Raw Input ({job.fileName})</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500">
                {excludedDuplicateCount > 0
                  ? `${Math.max(0, filteredRowIndices.length - excludedDuplicateCount)} active · ${excludedDuplicateCount} suppressed`
                  : `${filteredRowIndices.length} rows shown`}
              </span>
            </div>
            <div
              className="overflow-x-auto max-h-[460px]"
              onScroll={() => setHoveredTip(null)}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 w-10 font-mono">#</th>
                    {job.rawHeaders.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.rawRows[rIdx] || {};
                    const isDup = duplicateRowMap.has(rIdx);
                    return (
                      <tr
                        key={rIdx}
                        className={`h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          isDup ? 'bg-amber-50/35 dark:bg-amber-950/15' : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          {rIdx + 1}
                        </td>
                        {job.rawHeaders.map((rawH, cIdx) => {
                          const normH = job.cleanedHeaders[cIdx] || rawH;
                          const diff = diffLookup.get(`${rIdx}:${normH}`);
                          const val = String(row[rawH] ?? '');
                          const isFormulaErr = /^=?#(REF!|DIV\/0!|VALUE!|NAME\?|N\/A!?|NUM!|NULL!|SPILL!|CALC!)/i.test(
                            val.trim()
                          );

                          return (
                            <td
                              key={`${rIdx}-${rawH}`}
                              onMouseEnter={
                                val.trim().length > 22
                                  ? (e) => showCellTooltip(e, { label: val })
                                  : undefined
                              }
                              onMouseLeave={() => setHoveredTip(null)}
                              className={`py-2 px-3 whitespace-nowrap max-w-[180px] truncate ${
                                isFormulaErr
                                  ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 font-semibold'
                                  : diff
                                  ? 'bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                                  : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {val.trim() ? (
                                val
                              ) : (
                                <span className="text-slate-400/70">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Right Pane: Cleaned Output */}
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 px-4 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <span>Cleaned &amp; Normalized Output</span>
              <span className="font-mono tabular-nums text-[11px] text-emerald-600 dark:text-emerald-400">
                {job.cellDiffs.length} cells corrected
              </span>
            </div>
            <div
              className="overflow-x-auto max-h-[460px]"
              onScroll={() => setHoveredTip(null)}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <th className="py-2 px-3 w-10 font-mono">#</th>
                    {job.cleanedHeaders.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap text-blue-700 dark:text-blue-400">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.cleanedRows[rIdx] || {};
                    const dupSourceIdx = duplicateRowMap.get(rIdx);
                    const isDup = dupSourceIdx !== undefined;
                    const isExcluded = activeExcluded.has(rIdx);
                    const isDupOrigin = duplicateOriginRows.has(rIdx);

                    return (
                      <tr
                        key={rIdx}
                        className={`h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          isExcluded
                            ? 'bg-slate-100/80 dark:bg-slate-900/60 opacity-60'
                            : isDup
                            ? 'bg-amber-50/40 dark:bg-amber-950/20'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-slate-400 dark:text-slate-500 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                            {isDup && (
                              <>
                                <span className="rounded bg-amber-100 dark:bg-amber-900/50 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                                  [Duplicate Ingest]
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleRowExclude(rIdx)}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                    isExcluded
                                      ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                                      : 'border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                                  }`}
                                >
                                  {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                                </button>
                              </>
                            )}
                            {isDupOrigin && !isDup && (
                              <span className="rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-sans font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                                Primary
                              </span>
                            )}
                          </div>
                        </td>
                        {job.cleanedHeaders.map((normH) => {
                          const diff = diffLookup.get(`${rIdx}:${normH}`);
                          const val = normalizeDisplayCell(normH, row[normH]);
                          const isErrorMarker = val.startsWith('[ERROR') || val === '[MISSING]';
                          const isFormulaRepaired = diff?.changeType === 'formula_error' && !isErrorMarker;

                          return (
                            <td
                              key={`${rIdx}-${normH}`}
                              onMouseEnter={
                                diff
                                  ? (e) =>
                                      showCellTooltip(e, {
                                        label: isFormulaRepaired
                                          ? 'Formula Auto-Repaired'
                                          : 'Cell Normalized',
                                        rawValue: diff.rawValue,
                                        cleanedValue: val || diff.cleanedValue,
                                      })
                                  : val.length > 22
                                  ? (e) => showCellTooltip(e, { label: val })
                                  : undefined
                              }
                              onMouseLeave={() => setHoveredTip(null)}
                              className={`py-2 px-3 whitespace-nowrap max-w-[180px] truncate ${
                                isExcluded
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : isErrorMarker
                                  ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 font-semibold'
                                  : isFormulaRepaired
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold'
                                  : diff
                                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 font-medium'
                                  : 'text-slate-800 dark:text-slate-200'
                              }`}
                            >
                              {val ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{val}</span>
                                  {isFormulaRepaired && (
                                    <span className="rounded bg-emerald-100 dark:bg-emerald-900/60 px-1 py-0.5 text-[9px] font-sans font-semibold text-emerald-800 dark:text-emerald-300">
                                      [Auto-Repaired]
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-slate-400/70">—</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* View 3: Full-Width Cleaned Table with Inline Diff */}
      {viewMode === 'cleaned' && (
        <div
          className="overflow-x-auto max-h-[520px]"
          onScroll={() => setHoveredTip(null)}
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
              <tr className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 w-12 font-mono">#</th>
                {job.cleanedHeaders.map((h) => (
                  <th key={h} className="py-2.5 px-4 whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs font-mono tabular-nums">
              {visibleRowIndices.map((rIdx) => {
                const row = job.cleanedRows[rIdx] || {};
                const isDup = duplicateRowMap.has(rIdx);
                const isExcluded = activeExcluded.has(rIdx);
                const isDupOrigin = duplicateOriginRows.has(rIdx);
                return (
                  <tr
                    key={rIdx}
                    className={`h-10 hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                      isExcluded
                        ? 'bg-slate-100/80 dark:bg-slate-900/60 opacity-60'
                        : isDup
                        ? 'bg-amber-50/40 dark:bg-amber-950/20'
                        : ''
                    }`}
                  >
                    <td className="py-2 px-4 text-slate-400 dark:text-slate-500 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                        {isDup && (
                          <>
                            <span className="rounded bg-amber-100 dark:bg-amber-900/50 border border-amber-300 dark:border-amber-700 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap">
                              [Duplicate Ingest]
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleRowExclude(rIdx)}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 ${
                                isExcluded
                                  ? 'border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60'
                                  : 'border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50'
                              }`}
                            >
                              {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                            </button>
                          </>
                        )}
                        {isDupOrigin && !isDup && (
                          <span className="rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[10px] font-sans font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            Primary
                          </span>
                        )}
                      </div>
                    </td>
                    {job.cleanedHeaders.map((normH) => {
                      const diff = diffLookup.get(`${rIdx}:${normH}`);
                      const val = normalizeDisplayCell(normH, row[normH]);
                      const isErrorMarker = val.startsWith('[ERROR') || val === '[MISSING]';
                      const isFormulaRepaired = diff?.changeType === 'formula_error' && !isErrorMarker;
                      return (
                        <td
                          key={`${rIdx}-${normH}`}
                          className={`py-2 px-4 whitespace-nowrap ${
                            isExcluded
                              ? 'line-through text-slate-400 dark:text-slate-500'
                              : isErrorMarker
                              ? 'text-red-600 dark:text-red-400 font-semibold'
                              : diff
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/25 text-emerald-800 dark:text-emerald-300'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span>{val || '—'}</span>
                            {isFormulaRepaired && (
                              <span className="rounded bg-emerald-100 dark:bg-emerald-900/60 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-emerald-800 dark:text-emerald-300">
                                [Auto-Repaired]
                              </span>
                            )}
                            {diff && !isErrorMarker && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500">
                                <ArrowRight className="h-2.5 w-2.5" />
                                <span className="line-through">{diff.rawValue || '—'}</span>
                              </span>
                            )}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {filteredRowIndices.length === 0 && viewMode !== 'schema' && (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No rows match your current filter.
        </div>
      )}

      {viewMode !== 'schema' && filteredRowIndices.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-slate-800 px-5 py-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-mono tabular-nums">
            Showing {((safePage - 1) * PAGE_SIZE + 1).toLocaleString()}–
            {Math.min(safePage * PAGE_SIZE, filteredRowIndices.length).toLocaleString()} of{' '}
            {filteredRowIndices.length.toLocaleString()} rows
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
