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
    <section className="relative rounded-xl border border-[#4E216B] bg-[#220833]/95 shadow-sm">
      {/* Positioned Floating Diff Tooltip */}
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
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-[#D9B65B]/50 bg-[#14031F] px-3 py-2 text-[11px] leading-snug text-white shadow-2xl"
        >
          {hoveredTip.rawValue !== undefined && hoveredTip.cleanedValue !== undefined ? (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#E6C875]">
                {hoveredTip.label}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 font-mono break-all">
                <span className="text-[#F5C451] line-through">
                  {hoveredTip.rawValue || '—'}
                </span>
                <ArrowRight className="h-3 w-3 shrink-0 text-[#9B80B3]" />
                <span className="font-semibold text-emerald-300">
                  {hoveredTip.cleanedValue || '—'}
                </span>
              </div>
            </div>
          ) : (
            <div className="font-mono break-words text-white">{hoveredTip.label}</div>
          )}
        </div>
      )}

      {/* Toolbar Header */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-[#461B63] px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1">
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
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  viewMode === tab.id
                    ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                    : 'text-[#C8B3D8] hover:text-white border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode !== 'schema' && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B80B3]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter rows..."
                  className="h-8 w-44 sm:w-52 rounded-lg border border-[#562576] bg-[#1A0529] pl-8 pr-3 text-xs text-white placeholder:text-[#9B80B3] focus:border-[#E6C875] focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[#D1BEE0] cursor-pointer select-none whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={onlyModifiedRows}
                  onChange={(e) => {
                    setOnlyModifiedRows(e.target.checked);
                    setPage(1);
                  }}
                  className="h-3.5 w-3.5 rounded border-[#65308A] bg-[#1A0529] accent-[#E6C875]"
                />
                <span>Modified rows only ({modifiedRowIndices.size})</span>
              </label>

              {duplicateCount > 0 && (
                <label className="flex items-center gap-1.5 rounded-md border border-amber-400/35 bg-amber-400/12 px-2.5 py-1 text-xs font-semibold text-[#F5C451] cursor-pointer select-none whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={allDuplicatesExcluded}
                    onChange={(e) => {
                      handleSetAllDuplicatesExcluded(e.target.checked, duplicateIndices);
                    }}
                    className="h-3.5 w-3.5 rounded border-amber-400/50 bg-[#1A0529] accent-[#F5C451]"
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
            className="flex items-center gap-1.5 rounded-lg border border-[#5A297A] bg-[#2B0C40] px-3 py-2 text-xs font-semibold text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {freeQuotaExhausted ? (
              <Lock className="h-3.5 w-3.5 text-[#F5C451]" />
            ) : (
              <Download className="h-3.5 w-3.5 text-[#E6C875]" />
            )}
            <span>{exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExport(job.id, 'xlsx')}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer ${
              proExportsUnlocked
                ? 'border-[#5A297A] bg-[#2B0C40] text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55'
                : 'border-[#4D206B] bg-[#1E072E] text-[#C8B3D8] hover:border-[#E6C875]'
            }`}
          >
            {proExportsUnlocked ? (
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-[#F5C451]" />
            )}
            <span>{exportingFormat === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => onExport(job.id, 'pdf')}
            className="flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-3.5 py-2 text-xs font-bold text-[#1A0526] transition-all whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
          >
            {proExportsUnlocked ? (
              <FileText className="h-3.5 w-3.5" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-[#3B0D58]" />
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
              <tr className="border-b border-[#461B63] bg-[#1A0529] text-[11px] font-semibold text-[#BFA9D1]">
                <th className="py-2.5 px-4">Raw Header</th>
                <th className="py-2.5 px-4">Normalized Column</th>
                <th className="py-2.5 px-4">Inferred Type</th>
                <th className="py-2.5 px-4">Normalization Rule Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3D1557] text-xs">
              {job.schemaMappings.map((mapping, idx) => (
                <tr key={`${mapping.rawHeader}-${idx}`} className="hover:bg-[#2C0C42]/70">
                  <td className="py-3 px-4 font-mono text-[#C8B3D8]">
                    {mapping.rawHeader}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-[#F4DA8C]">
                    {mapping.normalizedHeader}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#E4D5F2]">
                    {mapping.detectedType}
                  </td>
                  <td className="py-3 px-4 text-[#C8B3D8]">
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
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#461B63]">
          {/* Left Pane: Raw Input */}
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-[#461B63] bg-[#1A0529] px-4 py-2 text-xs font-semibold text-[#E8DAF5]">
              <span>Raw Input ({job.fileName})</span>
              <span className="font-mono tabular-nums text-[11px] text-[#BFA9D1]">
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
                <thead className="sticky top-0 z-10 bg-[#1A0529] border-b border-[#461B63]">
                  <tr className="text-[11px] font-semibold text-[#BFA9D1]">
                    <th className="py-2 px-3 w-10 font-mono">#</th>
                    {job.rawHeaders.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#36114E] text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.rawRows[rIdx] || {};
                    const isDup = duplicateRowMap.has(rIdx);
                    return (
                      <tr
                        key={rIdx}
                        className={`h-10 hover:bg-[#2E0D44]/70 ${
                          isDup ? 'bg-amber-400/8' : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-[#9B80B3] whitespace-nowrap">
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
                                  ? 'bg-rose-500/20 text-rose-300 font-semibold'
                                  : diff
                                  ? 'bg-amber-400/12 text-[#F5C451]'
                                  : 'text-[#D5C3E5]'
                              }`}
                            >
                              {val.trim() ? (
                                val
                              ) : (
                                <span className="text-[#7E5E9B]">—</span>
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
            <div className="flex items-center justify-between border-b border-[#461B63] bg-[#1A0529] px-4 py-2 text-xs font-semibold text-white">
              <span>Cleaned &amp; Normalized Output</span>
              <span className="font-mono tabular-nums text-[11px] text-emerald-300">
                {job.cellDiffs.length} cells corrected
              </span>
            </div>
            <div
              className="overflow-x-auto max-h-[460px]"
              onScroll={() => setHoveredTip(null)}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[#1A0529] border-b border-[#461B63]">
                  <tr className="text-[11px] font-semibold text-[#BFA9D1]">
                    <th className="py-2 px-3 w-10 font-mono">#</th>
                    {job.cleanedHeaders.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap text-[#E6C875]">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#36114E] text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.cleanedRows[rIdx] || {};
                    const dupSourceIdx = duplicateRowMap.get(rIdx);
                    const isDup = dupSourceIdx !== undefined;
                    const isExcluded = activeExcluded.has(rIdx);
                    const isDupOrigin = duplicateOriginRows.has(rIdx);

                    return (
                      <tr
                        key={rIdx}
                        className={`h-10 hover:bg-[#2E0D44]/70 ${
                          isExcluded
                            ? 'bg-[#160422]/90 opacity-55'
                            : isDup
                            ? 'bg-amber-400/10'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-[#9B80B3] whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                            {isDup && (
                              <>
                                <span className="rounded bg-amber-400/15 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-[#F5C451] whitespace-nowrap">
                                  [Duplicate Ingest]
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleRowExclude(rIdx)}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    isExcluded
                                      ? 'border-[#D9B65B]/50 bg-[#3A1356] text-[#F4DA8C] hover:bg-[#4B196E]'
                                      : 'border-rose-400/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                                  }`}
                                >
                                  {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                                </button>
                              </>
                            )}
                            {isDupOrigin && !isDup && (
                              <span className="rounded bg-[#32104B] border border-[#5A297A] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#D8C5E8] whitespace-nowrap">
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
                                  ? 'line-through text-[#8D6FA6]'
                                  : isErrorMarker
                                  ? 'bg-rose-500/20 text-rose-300 font-semibold'
                                  : isFormulaRepaired
                                  ? 'bg-emerald-500/15 text-emerald-300 font-semibold'
                                  : diff
                                  ? 'bg-emerald-500/10 text-emerald-300 font-medium'
                                  : 'text-[#F5ECFF]'
                              }`}
                            >
                              {val ? (
                                <span className="inline-flex items-center gap-1.5">
                                  <span>{val}</span>
                                  {isFormulaRepaired && (
                                    <span className="rounded bg-emerald-500/20 border border-emerald-400/35 px-1 py-0.5 text-[9px] font-sans font-semibold text-emerald-200">
                                      [Auto-Repaired]
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="text-[#7E5E9B]">—</span>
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
            <thead className="sticky top-0 z-10 bg-[#1A0529] border-b border-[#461B63]">
              <tr className="text-[11px] font-semibold text-[#BFA9D1]">
                <th className="py-2.5 px-4 w-12 font-mono">#</th>
                {job.cleanedHeaders.map((h) => (
                  <th key={h} className="py-2.5 px-4 whitespace-nowrap text-[#E6C875]">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#36114E] text-xs font-mono tabular-nums">
              {visibleRowIndices.map((rIdx) => {
                const row = job.cleanedRows[rIdx] || {};
                const isDup = duplicateRowMap.has(rIdx);
                const isExcluded = activeExcluded.has(rIdx);
                const isDupOrigin = duplicateOriginRows.has(rIdx);
                return (
                  <tr
                    key={rIdx}
                    className={`h-10 hover:bg-[#2E0D44]/70 ${
                      isExcluded
                        ? 'bg-[#160422]/90 opacity-55'
                        : isDup
                        ? 'bg-amber-400/10'
                        : ''
                    }`}
                  >
                    <td className="py-2 px-4 text-[#9B80B3] whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                        {isDup && (
                          <>
                            <span className="rounded bg-amber-400/15 border border-amber-400/40 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-[#F5C451] whitespace-nowrap">
                              [Duplicate Ingest]
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleRowExclude(rIdx)}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isExcluded
                                  ? 'border-[#D9B65B]/50 bg-[#3A1356] text-[#F4DA8C] hover:bg-[#4B196E]'
                                  : 'border-rose-400/45 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                              }`}
                            >
                              {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                            </button>
                          </>
                        )}
                        {isDupOrigin && !isDup && (
                          <span className="rounded bg-[#32104B] border border-[#5A297A] px-1.5 py-0.5 text-[10px] font-sans font-medium text-[#D8C5E8] whitespace-nowrap">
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
                              ? 'line-through text-[#8D6FA6]'
                              : isErrorMarker
                              ? 'text-rose-300 font-semibold'
                              : diff
                              ? 'bg-emerald-500/10 text-emerald-300'
                              : 'text-[#F5ECFF]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span>{val || '—'}</span>
                            {isFormulaRepaired && (
                              <span className="rounded bg-emerald-500/20 border border-emerald-400/35 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-emerald-200">
                                [Auto-Repaired]
                              </span>
                            )}
                            {diff && !isErrorMarker && (
                              <span className="inline-flex items-center gap-1 text-[10px] text-[#9B80B3]">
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
        <div className="py-10 text-center text-xs text-[#BFA9D1]">
          No rows match your current filter.
        </div>
      )}

      {viewMode !== 'schema' && filteredRowIndices.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#461B63] px-5 py-3 text-xs text-[#C8B3D8]">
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
              className="rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums text-[#E6C875]">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
