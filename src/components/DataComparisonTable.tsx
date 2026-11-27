import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ClipboardCopy,
  CopyCheck,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  Pencil,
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
  onUpdateCell?: (rowIndex: number, column: string, nextValue: string) => Promise<void> | void;
  highlightedRowIndex?: number | null;
  onClearHighlight?: () => void;
}

type TableViewMode = 'split' | 'cleaned' | 'schema';
type QuickFilterMode = 'all' | 'modified' | 'formulas' | 'duplicates' | 'alerts';

interface FloatingTooltipState {
  x: number;
  y: number;
  placeBelow: boolean;
  label: string;
  rawValue?: string;
  cleanedValue?: string;
}

const PLACEHOLDER_EMPTY_TEXT_REGEX = /^(empty|null|undefined|n\/a|\(empty\)|none|nil)$/i;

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

function parseSortableNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s || s.startsWith('=') || s.startsWith('[ERROR') || s === '[MISSING]') return null;
  const neg = /^\(.*\)$/.test(s);
  let cleaned = s
    .replace(/\b(USD|EUR|GBP|CAD|AUD|JPY|CHF|NZD|SGD|HKD|PKR|INR)\b/gi, '')
    .replace(/(CA\$|AU\$|US\$|NZ\$|HK\$|S\$|C\$|A\$|Rs\.?)/gi, '')
    .replace(/[$€£¥₹%\s()]/g, '');
  if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(cleaned) || /^-?\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? (neg ? -Math.abs(n) : n) : null;
}

/**
 * Enforces canonical executive financial column ordering:
 * 1. transaction_date
 * 2. vendor_payee
 * 3. department_category
 * 4. normalized_amount
 * 5. currency_code
 * 6. payment_status
 * 7. notes
 * 8. remaining columns (raw_amount strictly last)
 */
function orderCleanedHeaders(headers: string[]): string[] {
  const rankFor = (h: string): number => {
    const l = h.toLowerCase().trim();
    if (l === 'raw_amount') return 999;
    if (l === 'transaction_date') return 1;
    if (/(^|_)date($|_)|^dt$|timestamp/.test(l)) return 2;
    if (l === 'vendor_payee') return 10;
    if (/(vendor|payee|merchant|supplier|counterparty|client|customer)/.test(l) && !/id$/.test(l)) return 11;
    if (l === 'department_category') return 20;
    if (/(department|dept|category|cost_center|gl_account)/.test(l)) return 21;
    if (l === 'normalized_amount') return 30;
    if (/^(total_amount|line_total|net_total|amount|total|revenue|balance)$/.test(l)) return 31;
    if (l === 'currency_code') return 40;
    if (/^currency$|^curr$|^ccy$/.test(l)) return 41;
    if (l === 'payment_status') return 50;
    if (/status/.test(l)) return 51;
    if (l === 'notes') return 60;
    if (/(note|memo|comment|remark)/.test(l)) return 61;
    return 100;
  };

  return [...headers]
    .map((h, idx) => ({ h, idx, rank: rankFor(h) }))
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.idx - b.idx))
    .map((item) => item.h);
}

function isAmountColumn(header: string): boolean {
  const l = header.toLowerCase();
  if (l === 'raw_amount' || /rate|pct|percent|qty|quantity|count/.test(l)) return false;
  return (
    l === 'normalized_amount' ||
    /(normalized_amount|total[\s_-]?amount|line[\s_-]?total|^amount$|^total$|revenue|mrr|balance|subtotal|unit_price|price|cost|spend)/.test(
      l
    )
  );
}

function isCurrencyCodeColumn(header: string): boolean {
  const l = header.toLowerCase();
  return l === 'currency_code' || l === 'currency' || l === 'ccy';
}

function isStatusColumn(header: string): boolean {
  const l = header.toLowerCase();
  return l === 'payment_status' || l === 'status';
}

function currencySymbolForCode(code: string | undefined): string {
  switch ((code || '').trim().toUpperCase()) {
    case 'EUR':
      return '€';
    case 'GBP':
      return '£';
    case 'JPY':
      return '¥';
    case 'INR':
      return '₹';
    case 'CAD':
      return 'CA$';
    case 'AUD':
      return 'A$';
    case 'USD':
      return '$';
    default:
      return '$';
  }
}

function formatNormalizedAmountDisplay(
  rawVal: string,
  rowCurrencyCode?: string
): { text: string; isNegative: boolean } {
  const trimmed = rawVal.trim();
  if (!trimmed || trimmed.startsWith('[ERROR') || trimmed === '[MISSING]') {
    return { text: trimmed, isNegative: false };
  }
  const num = parseSortableNumber(trimmed);
  if (num === null) {
    return { text: trimmed, isNegative: trimmed.startsWith('-') };
  }
  const isNegative = num < 0;
  // Detect symbol already present in string, else derive from row currency_code
  let sym = '';
  if (/€/.test(trimmed)) sym = '€';
  else if (/£/.test(trimmed)) sym = '£';
  else if (/¥/.test(trimmed)) sym = '¥';
  else if (/₹/.test(trimmed)) sym = '₹';
  else if (/CA\$/i.test(trimmed)) sym = 'CA$';
  else if (/A\$|AU\$/i.test(trimmed)) sym = 'A$';
  else if (/\$/.test(trimmed)) sym = '$';
  else sym = currencySymbolForCode(rowCurrencyCode);

  const absFormatted = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return {
    text: `${isNegative ? '-' : ''}${sym}${absFormatted}`,
    isNegative,
  };
}

function getCurrencyBadgeClasses(code: string): string {
  switch (code.trim().toUpperCase()) {
    case 'USD':
      return 'border-blue-200 bg-blue-50 text-blue-700';
    case 'EUR':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'GBP':
      return 'border-indigo-200 bg-indigo-50 text-indigo-700';
    case 'CAD':
    case 'AUD':
      return 'border-cyan-200 bg-cyan-50 text-cyan-700';
    default:
      return 'border-slate-200 bg-slate-100 text-slate-700';
  }
}

function getStatusPillClasses(status: string): string {
  const s = status.trim().toLowerCase();
  if (/^(paid|completed|cleared|reconciled|active|verified)$/.test(s)) {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  if (/^(settled|approved|posted|confirmed)$/.test(s)) {
    return 'border-blue-200 bg-blue-50 text-blue-700';
  }
  if (/^(pending|processing|in review|open|scheduled|unpaid)$/.test(s)) {
    return 'border-amber-200 bg-amber-50 text-amber-700';
  }
  if (/^(failed|overdue|refunded|disputed|cancelled|canceled|declined|void)$/.test(s)) {
    return 'border-rose-200 bg-rose-50 text-rose-700';
  }
  return 'border-slate-200 bg-slate-100 text-slate-700';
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
  onUpdateCell,
  highlightedRowIndex = null,
  onClearHighlight,
}: DataComparisonTableProps) {
  const [viewMode, setViewMode] = useState<TableViewMode>('split');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilterMode>('all');
  const [sortConfig, setSortConfig] = useState<{ column: string; dir: 'asc' | 'desc' } | null>(null);
  const [localExcluded, setLocalExcluded] = useState<Set<number>>(() => new Set());
  const [page, setPage] = useState(1);
  const [hoveredTip, setHoveredTip] = useState<FloatingTooltipState | null>(null);
  const [copiedTsv, setCopiedTsv] = useState(false);

  // Inline cell editing state
  const [editingCell, setEditingCell] = useState<{
    rowIndex: number;
    column: string;
    initialValue: string;
  } | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const editCommittedRef = useRef(false);
  const tableContainerRef = useRef<HTMLElement | null>(null);

  const PAGE_SIZE = 100;
  const activeExcluded = excludedRowIndices ?? localExcluded;

  // Canonical financial column ordering for Cleaned & Normalized Output
  const orderedCleanedHeaders = useMemo(
    () => orderCleanedHeaders(job.cleanedHeaders),
    [job.cleanedHeaders]
  );

  // Reset sorting and editing state when switching jobs
  useEffect(() => {
    setSortConfig(null);
    setQuickFilter('all');
    setSearchQuery('');
    setPage(1);
    setEditingCell(null);
  }, [job.id]);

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

  const modifiedRowIndices = useMemo(
    () => new Set(job.cellDiffs.map((d) => d.rowIndex)),
    [job.cellDiffs]
  );

  const formulaRowIndices = useMemo(
    () =>
      new Set(
        job.cellDiffs
          .filter((d) => d.changeType === 'formula_error')
          .map((d) => d.rowIndex)
      ),
    [job.cellDiffs]
  );

  // Detect duplicate ingest rows reliably (matching primary columns excluding free-text notes/comments + anomaly log)
  const { duplicateRowMap, duplicateOriginRows } = useMemo(() => {
    const dupMap = new Map<number, number>();
    const origins = new Set<number>();

    const keyHeaders = orderedCleanedHeaders
      .filter((h) => h !== 'raw_amount' && !/(note|memo|comment|remark|desc)/i.test(h))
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
  }, [orderedCleanedHeaders, job.cleanedRows, job.anomalies]);

  // Identify rows with critical/warning anomalies or negative monetary balances
  const alertRowIndices = useMemo(() => {
    const set = new Set<number>();
    for (const anom of job.anomalies) {
      if (anom.severity === 'critical' || anom.severity === 'warning') {
        const match = anom.location.match(/\brow\s*(\d+)\b/i);
        if (match) {
          const idx = Number(match[1]) - 1;
          if (idx >= 0 && idx < job.cleanedRows.length) set.add(idx);
        }
      }
    }
    const amtCol =
      orderedCleanedHeaders.find((h) => h === 'normalized_amount') ||
      orderedCleanedHeaders.find(
        (h) =>
          /(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|balance)/i.test(h) &&
          !/raw_amount|unit[\s_-]?price|tax|rate/i.test(h)
      );
    if (amtCol) {
      job.cleanedRows.forEach((row, idx) => {
        const num = parseSortableNumber(String(row[amtCol] ?? ''));
        if (num !== null && num < 0) set.add(idx);
      });
    }
    return set;
  }, [job.anomalies, orderedCleanedHeaders, job.cleanedRows]);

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
      if (quickFilter === 'modified' && !modifiedRowIndices.has(i)) continue;
      if (quickFilter === 'formulas' && !formulaRowIndices.has(i)) continue;
      if (quickFilter === 'duplicates' && !duplicateRowMap.has(i) && !duplicateOriginRows.has(i)) {
        continue;
      }
      if (quickFilter === 'alerts' && !alertRowIndices.has(i)) continue;

      if (q) {
        const rawValues = Object.values(job.rawRows[i] || {}).join(' ').toLowerCase();
        const cleanValues = Object.values(job.cleanedRows[i] || {}).join(' ').toLowerCase();
        if (!rawValues.includes(q) && !cleanValues.includes(q)) continue;
      }

      indices.push(i);
    }

    if (sortConfig) {
      const { column, dir } = sortConfig;
      const mult = dir === 'asc' ? 1 : -1;
      indices.sort((aIdx, bIdx) => {
        const aRaw = normalizeDisplayCell(column, job.cleanedRows[aIdx]?.[column]);
        const bRaw = normalizeDisplayCell(column, job.cleanedRows[bIdx]?.[column]);
        if (!aRaw && !bRaw) return aIdx - bIdx;
        if (!aRaw) return 1;
        if (!bRaw) return -1;

        const aNum = parseSortableNumber(aRaw);
        const bNum = parseSortableNumber(bRaw);
        if (aNum !== null && bNum !== null) {
          return (aNum - bNum) * mult;
        }
        return aRaw.localeCompare(bRaw, undefined, { numeric: true, sensitivity: 'base' }) * mult;
      });
    }

    return indices;
  }, [
    job.cleanedRows,
    job.rawRows,
    modifiedRowIndices,
    formulaRowIndices,
    duplicateRowMap,
    duplicateOriginRows,
    alertRowIndices,
    quickFilter,
    searchQuery,
    sortConfig,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRowIndices.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const visibleRowIndices = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRowIndices.slice(start, start + PAGE_SIZE);
  }, [filteredRowIndices, safePage]);

  // Jump to and smoothly scroll highlighted row when selected from Executive Anomaly Log
  useEffect(() => {
    if (highlightedRowIndex === null || highlightedRowIndex === undefined) return;
    if (viewMode === 'schema') {
      setViewMode('split');
    }
    const posInFiltered = filteredRowIndices.indexOf(highlightedRowIndex);
    if (posInFiltered < 0) {
      setQuickFilter('all');
      setSearchQuery('');
      setSortConfig(null);
      setPage(Math.floor(highlightedRowIndex / PAGE_SIZE) + 1);
    } else {
      const targetPage = Math.floor(posInFiltered / PAGE_SIZE) + 1;
      setPage(targetPage);
    }

    const scrollTimer = window.setTimeout(() => {
      const rowEl = tableContainerRef.current?.querySelector(
        `[data-cleaned-row="${highlightedRowIndex}"]`
      );
      if (rowEl) {
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 80);

    const clearTimer = window.setTimeout(() => {
      onClearHighlight?.();
    }, 3800);

    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
  }, [highlightedRowIndex]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleToggleSort = (column: string) => {
    setPage(1);
    setSortConfig((prev) => {
      if (!prev || prev.column !== column) return { column, dir: 'asc' };
      if (prev.dir === 'asc') return { column, dir: 'desc' };
      return null;
    });
  };

  const handleCopyCleanTsv = async () => {
    const activeRows = job.cleanedRows.filter((_, idx) => !activeExcluded.has(idx));
    const sanitizeCell = (v: string) => v.replace(/\t/g, ' ').replace(/\r?\n/g, ' ');
    const lines = [
      orderedCleanedHeaders.map(sanitizeCell).join('\t'),
      ...activeRows.map((row) =>
        orderedCleanedHeaders
          .map((h) => sanitizeCell(normalizeDisplayCell(h, row[h])))
          .join('\t')
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedTsv(true);
      window.setTimeout(() => setCopiedTsv(false), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const beginInlineEdit = (rowIndex: number, column: string, currentVal: string) => {
    if (!onUpdateCell || column === 'raw_amount') return;
    editCommittedRef.current = false;
    setHoveredTip(null);
    setEditingCell({ rowIndex, column, initialValue: currentVal });
    setEditDraft(currentVal);
  };

  const commitInlineEdit = async () => {
    if (!editingCell || !onUpdateCell || editCommittedRef.current) return;
    editCommittedRef.current = true;
    const { rowIndex, column, initialValue } = editingCell;
    const trimmedNext = editDraft.trim();
    setEditingCell(null);
    if (trimmedNext === initialValue.trim()) return;

    const key = `${rowIndex}:${column}`;
    setSavingCellKey(key);
    try {
      await onUpdateCell(rowIndex, column, trimmedNext);
    } finally {
      setSavingCellKey(null);
    }
  };

  const cancelInlineEdit = () => {
    editCommittedRef.current = true;
    setEditingCell(null);
  };

  const showCellTooltip = (
    e: MouseEvent<HTMLTableCellElement>,
    payload: { label: string; rawValue?: string; cleanedValue?: string }
  ) => {
    if (editingCell) return;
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

  const renderSortIcon = (header: string) => {
    if (sortConfig?.column === header) {
      return sortConfig.dir === 'asc' ? (
        <ArrowUp className="h-3 w-3 text-blue-600 shrink-0" />
      ) : (
        <ArrowDown className="h-3 w-3 text-blue-600 shrink-0" />
      );
    }
    return <ArrowUpDown className="h-3 w-3 text-slate-400 opacity-70 group-hover:opacity-100 shrink-0" />;
  };

  const renderFormattedCellValue = (
    header: string,
    val: string,
    row: Record<string, string>,
    isSavingThis: boolean,
    isExcluded: boolean
  ) => {
    if (isSavingThis) {
      return <span className="text-blue-600 font-medium">Saving...</span>;
    }
    if (!val) {
      return <span className="text-slate-300">—</span>;
    }
    if (isCurrencyCodeColumn(header)) {
      const code = val.trim().toUpperCase();
      return (
        <span
          className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold tracking-wide ${
            isExcluded ? 'border-slate-200 bg-slate-100 text-slate-400' : getCurrencyBadgeClasses(code)
          }`}
        >
          {code}
        </span>
      );
    }
    if (isStatusColumn(header)) {
      return (
        <span
          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-sans text-[11px] font-semibold ${
            isExcluded ? 'border-slate-200 bg-slate-100 text-slate-400' : getStatusPillClasses(val)
          }`}
        >
          {val}
        </span>
      );
    }
    if (isAmountColumn(header)) {
      const formatted = formatNormalizedAmountDisplay(val, row.currency_code);
      return (
        <span
          className={`font-mono font-bold tabular-nums ${
            isExcluded
              ? 'text-slate-400'
              : formatted.isNegative
              ? 'text-rose-600'
              : 'text-slate-900'
          }`}
        >
          {formatted.text}
        </span>
      );
    }
    return <span>{val}</span>;
  };

  return (
    <section
      ref={tableContainerRef}
      className="relative rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      {/* Positioned Floating Diff Tooltip */}
      {hoveredTip && !editingCell && (
        <div
          role="tooltip"
          style={{
            left: `${hoveredTip.x}px`,
            top: `${hoveredTip.y}px`,
            transform: hoveredTip.placeBelow
              ? 'translate(-50%, 0)'
              : 'translate(-50%, -100%)',
          }}
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] leading-snug text-white shadow-xl"
        >
          {hoveredTip.rawValue !== undefined && hoveredTip.cleanedValue !== undefined ? (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-300">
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
            <div className="font-mono break-words text-white">{hoveredTip.label}</div>
          )}
        </div>
      )}

      {/* Toolbar Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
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
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === tab.id
                      ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {viewMode !== 'schema' && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search cells..."
                  className="h-8 w-44 sm:w-52 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Export Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyCleanTsv}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Copy active cleaned table as TSV for instant paste into Excel or Google Sheets"
            >
              {copiedTsv ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied TSV</span>
                </>
              ) : (
                <>
                  <ClipboardCopy className="h-3.5 w-3.5 text-slate-500" />
                  <span>Copy TSV</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => onExport(job.id, 'csv')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {freeQuotaExhausted ? (
                <Lock className="h-3.5 w-3.5 text-amber-600" />
              ) : (
                <Download className="h-3.5 w-3.5 text-blue-600" />
              )}
              <span>{exportingFormat === 'csv' ? 'Exporting...' : 'Export CSV'}</span>
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => onExport(job.id, 'xlsx')}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer ${
                proExportsUnlocked
                  ? 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900'
              }`}
            >
              {proExportsUnlocked ? (
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-amber-600" />
              )}
              <span>{exportingFormat === 'xlsx' ? 'Building XLSX...' : 'Export XLSX'}</span>
            </button>

            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => onExport(job.id, 'pdf')}
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              {proExportsUnlocked ? (
                <FileText className="h-3.5 w-3.5" />
              ) : (
                <Lock className="h-3.5 w-3.5 text-blue-100" />
              )}
              <span>{exportingFormat === 'pdf' ? 'Rendering PDF...' : 'Pre-Audit PDF'}</span>
            </button>
          </div>
        </div>

        {/* Secondary Audit Filter Bar + Duplicate Suppression + Inline Edit Hint */}
        {viewMode !== 'schema' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                {(
                  [
                    { id: 'all', label: `All (${job.cleanedRows.length})` },
                    { id: 'modified', label: `Modified (${modifiedRowIndices.size})` },
                    { id: 'formulas', label: `Formulas (${formulaRowIndices.size})` },
                    { id: 'duplicates', label: `Duplicates (${duplicateCount})` },
                    { id: 'alerts', label: `Alerts (${alertRowIndices.size})` },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => {
                      setQuickFilter(chip.id);
                      setPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      quickFilter === chip.id
                        ? 'bg-white text-slate-900 border border-slate-200 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              {duplicateCount > 0 && (
                <label className="flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 cursor-pointer select-none whitespace-nowrap shrink-0">
                  <input
                    type="checkbox"
                    checked={allDuplicatesExcluded}
                    onChange={(e) => {
                      handleSetAllDuplicatesExcluded(e.target.checked, duplicateIndices);
                    }}
                    className="h-3.5 w-3.5 rounded border-amber-400 bg-white accent-amber-600"
                  />
                  <CopyCheck className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                  <span>
                    {excludedDuplicateCount > 0
                      ? `Excluding ${excludedDuplicateCount}/${duplicateCount} Duplicate${duplicateCount > 1 ? 's' : ''} from Export`
                      : `Exclude All Duplicates (${duplicateCount})`}
                  </span>
                </label>
              )}
            </div>

            {onUpdateCell && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <Pencil className="h-3 w-3 text-blue-600 shrink-0" />
                <span>Double-click any cleaned cell to apply a persisted manual audit override</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* View 1: Schema Mapping Table */}
      {viewMode === 'schema' && (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-2.5 px-4">Raw Header</th>
                <th className="py-2.5 px-4">Normalized Column</th>
                <th className="py-2.5 px-4">Inferred Type</th>
                <th className="py-2.5 px-4">Normalization Rule Applied</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {job.schemaMappings.map((mapping, idx) => (
                <tr key={`${mapping.rawHeader}-${idx}`} className="hover:bg-slate-50/80">
                  <td className="py-3 px-4 font-mono text-slate-600">
                    {mapping.rawHeader}
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-blue-700">
                    {mapping.normalizedHeader}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700">
                    <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px]">
                      {mapping.detectedType}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600">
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
        <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Left Pane: Raw Input */}
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700">
              <span className="truncate">Raw Input ({job.fileName})</span>
              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0 ml-2">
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
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-semibold text-slate-600">
                    <th className="py-2 px-3 w-10 font-mono">#</th>
                    {job.rawHeaders.map((h) => (
                      <th key={h} className="py-2 px-3 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.rawRows[rIdx] || {};
                    const isDup = duplicateRowMap.has(rIdx);
                    const isHighlighted = highlightedRowIndex === rIdx;
                    return (
                      <tr
                        key={rIdx}
                        className={`h-10 transition-colors hover:bg-slate-50 ${
                          isHighlighted
                            ? 'bg-amber-50 ring-1 ring-inset ring-amber-400'
                            : isDup
                            ? 'bg-amber-50/50'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-slate-400 whitespace-nowrap">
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
                                  ? 'bg-rose-50 text-rose-700 font-semibold'
                                  : diff
                                  ? 'bg-amber-50/80 text-amber-800'
                                  : 'text-slate-600'
                              }`}
                            >
                              {val.trim() ? (
                                val
                              ) : (
                                <span className="text-slate-300">—</span>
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

          {/* Right Pane: Cleaned & Normalized Output (Canonical Column Order) */}
          <div className="min-w-0">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-900">
              <span>Cleaned &amp; Normalized Output</span>
              <span className="font-mono tabular-nums text-[11px] text-emerald-700">
                {job.cellDiffs.length} cells corrected
                {sortConfig ? ` · sorted ${sortConfig.dir}` : ''}
              </span>
            </div>
            <div
              className="overflow-x-auto max-h-[460px]"
              onScroll={() => setHoveredTip(null)}
            >
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
                  <tr className="text-[11px] font-semibold text-slate-700">
                    <th className="py-2 px-3 w-10 font-mono text-slate-500">#</th>
                    {orderedCleanedHeaders.map((h) => {
                      const rightAlign = isAmountColumn(h);
                      return (
                        <th
                          key={h}
                          className={`py-2 px-3 whitespace-nowrap ${
                            rightAlign ? 'text-right' : 'text-left'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleSort(h)}
                            className={`group inline-flex items-center gap-1 hover:text-blue-700 transition-colors cursor-pointer ${
                              rightAlign ? 'justify-end' : ''
                            }`}
                            title={`Sort by ${h}`}
                          >
                            <span>{h}</span>
                            {renderSortIcon(h)}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
                  {visibleRowIndices.map((rIdx) => {
                    const row = job.cleanedRows[rIdx] || {};
                    const dupSourceIdx = duplicateRowMap.get(rIdx);
                    const isDup = dupSourceIdx !== undefined;
                    const isExcluded = activeExcluded.has(rIdx);
                    const isDupOrigin = duplicateOriginRows.has(rIdx);
                    const isHighlighted = highlightedRowIndex === rIdx;

                    return (
                      <tr
                        key={rIdx}
                        data-cleaned-row={rIdx}
                        className={`h-10 transition-colors hover:bg-slate-50 ${
                          isHighlighted
                            ? 'bg-amber-50 ring-1 ring-inset ring-amber-400'
                            : isExcluded
                            ? 'bg-slate-50 opacity-55'
                            : isDup
                            ? 'bg-amber-50/60'
                            : ''
                        }`}
                      >
                        <td className="py-2 px-3 text-slate-400 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                            {isDup && (
                              <>
                                <span className="rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800 whitespace-nowrap">
                                  [Duplicate Ingest]
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleRowExclude(rIdx)}
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                    isExcluded
                                      ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100'
                                      : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                                  }`}
                                >
                                  {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                                </button>
                              </>
                            )}
                            {isDupOrigin && !isDup && (
                              <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-sans font-medium text-slate-600 whitespace-nowrap">
                                Primary
                              </span>
                            )}
                          </div>
                        </td>
                        {orderedCleanedHeaders.map((normH) => {
                          const diff = diffLookup.get(`${rIdx}:${normH}`);
                          const val = normalizeDisplayCell(normH, row[normH]);
                          const isErrorMarker = val.startsWith('[ERROR') || val === '[MISSING]';
                          const isFormulaRepaired =
                            diff?.changeType === 'formula_error' && !isErrorMarker;
                          const isManualOverride = diff?.changeType === 'manual_override';
                          const isEditingThis =
                            editingCell?.rowIndex === rIdx && editingCell?.column === normH;
                          const isSavingThis = savingCellKey === `${rIdx}:${normH}`;
                          const canEdit = Boolean(onUpdateCell) && normH !== 'raw_amount' && !isExcluded;
                          const rightAlign = isAmountColumn(normH);

                          return (
                            <td
                              key={`${rIdx}-${normH}`}
                              onDoubleClick={() => canEdit && beginInlineEdit(rIdx, normH, val)}
                              onMouseEnter={
                                diff
                                  ? (e) =>
                                      showCellTooltip(e, {
                                        label: isManualOverride
                                          ? 'Manual Override (Audit Persisted)'
                                          : isFormulaRepaired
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
                              className={`group/cell py-2 px-3 whitespace-nowrap max-w-[220px] truncate ${
                                rightAlign ? 'text-right' : 'text-left'
                              } ${
                                isExcluded
                                  ? 'line-through text-slate-400'
                                  : isErrorMarker
                                  ? 'bg-rose-50 text-rose-700 font-semibold'
                                  : isManualOverride
                                  ? 'bg-blue-50 text-blue-700 font-semibold'
                                  : isFormulaRepaired
                                  ? 'bg-emerald-50 text-emerald-700 font-semibold'
                                  : diff
                                  ? 'bg-emerald-50/50 text-emerald-800 font-medium'
                                  : 'text-slate-900'
                              } ${canEdit ? 'cursor-text' : ''}`}
                            >
                              {isEditingThis ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={editDraft}
                                  onChange={(e) => setEditDraft(e.target.value)}
                                  onBlur={commitInlineEdit}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      commitInlineEdit();
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      cancelInlineEdit();
                                    }
                                  }}
                                  className="w-full min-w-[90px] rounded border border-blue-500 bg-white px-1.5 py-0.5 font-mono text-xs text-slate-900 focus:outline-none shadow-xs"
                                />
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1.5 ${
                                    rightAlign ? 'justify-end' : ''
                                  }`}
                                >
                                  {renderFormattedCellValue(normH, val, row, isSavingThis, isExcluded)}
                                  {isManualOverride && !isSavingThis && (
                                    <span className="rounded bg-blue-100 border border-blue-200 px-1 py-0.5 text-[9px] font-sans font-semibold text-blue-700">
                                      [Override]
                                    </span>
                                  )}
                                  {isFormulaRepaired && !isManualOverride && !isSavingThis && (
                                    <span className="rounded bg-emerald-100 border border-emerald-300 px-1 py-0.5 text-[9px] font-sans font-semibold text-emerald-800">
                                      [Auto-Repaired]
                                    </span>
                                  )}
                                  {canEdit && !isSavingThis && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        beginInlineEdit(rIdx, normH, val);
                                      }}
                                      className="opacity-0 group-hover/cell:opacity-100 text-blue-600 hover:text-blue-800 transition-opacity cursor-pointer"
                                      title="Edit cell value"
                                      aria-label={`Edit Row ${rIdx + 1} ${normH}`}
                                    >
                                      <Pencil className="h-2.5 w-2.5" />
                                    </button>
                                  )}
                                </span>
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

      {/* View 3: Full-Width Cleaned Table with Inline Diff (Canonical Column Order) */}
      {viewMode === 'cleaned' && (
        <div
          className="overflow-x-auto max-h-[520px]"
          onScroll={() => setHoveredTip(null)}
        >
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-[11px] font-semibold text-slate-700">
                <th className="py-2.5 px-4 w-12 font-mono text-slate-500">#</th>
                {orderedCleanedHeaders.map((h) => {
                  const rightAlign = isAmountColumn(h);
                  return (
                    <th
                      key={h}
                      className={`py-2.5 px-4 whitespace-nowrap ${
                        rightAlign ? 'text-right' : 'text-left'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleSort(h)}
                        className={`group inline-flex items-center gap-1 hover:text-blue-700 transition-colors cursor-pointer ${
                          rightAlign ? 'justify-end' : ''
                        }`}
                        title={`Sort by ${h}`}
                      >
                        <span>{h}</span>
                        {renderSortIcon(h)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs font-mono tabular-nums">
              {visibleRowIndices.map((rIdx) => {
                const row = job.cleanedRows[rIdx] || {};
                const isDup = duplicateRowMap.has(rIdx);
                const isExcluded = activeExcluded.has(rIdx);
                const isDupOrigin = duplicateOriginRows.has(rIdx);
                const isHighlighted = highlightedRowIndex === rIdx;
                return (
                  <tr
                    key={rIdx}
                    data-cleaned-row={rIdx}
                    className={`h-10 transition-colors hover:bg-slate-50 ${
                      isHighlighted
                        ? 'bg-amber-50 ring-1 ring-inset ring-amber-400'
                        : isExcluded
                        ? 'bg-slate-50 opacity-55'
                        : isDup
                        ? 'bg-amber-50/60'
                        : ''
                    }`}
                  >
                    <td className="py-2 px-4 text-slate-400 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className={isExcluded ? 'line-through' : ''}>{rIdx + 1}</span>
                        {isDup && (
                          <>
                            <span className="rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-amber-800 whitespace-nowrap">
                              [Duplicate Ingest]
                            </span>
                            <button
                              type="button"
                              onClick={() => handleToggleRowExclude(rIdx)}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isExcluded
                                  ? 'border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100'
                                  : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              }`}
                            >
                              {isExcluded ? '[Keep Duplicate]' : '[Merge / Exclude]'}
                            </button>
                          </>
                        )}
                        {isDupOrigin && !isDup && (
                          <span className="rounded bg-slate-100 border border-slate-200 px-1.5 py-0.5 text-[10px] font-sans font-medium text-slate-600 whitespace-nowrap">
                            Primary
                          </span>
                        )}
                      </div>
                    </td>
                    {orderedCleanedHeaders.map((normH) => {
                      const diff = diffLookup.get(`${rIdx}:${normH}`);
                      const val = normalizeDisplayCell(normH, row[normH]);
                      const isErrorMarker = val.startsWith('[ERROR') || val === '[MISSING]';
                      const isFormulaRepaired =
                        diff?.changeType === 'formula_error' && !isErrorMarker;
                      const isManualOverride = diff?.changeType === 'manual_override';
                      const isEditingThis =
                        editingCell?.rowIndex === rIdx && editingCell?.column === normH;
                      const isSavingThis = savingCellKey === `${rIdx}:${normH}`;
                      const canEdit = Boolean(onUpdateCell) && normH !== 'raw_amount' && !isExcluded;
                      const rightAlign = isAmountColumn(normH);

                      return (
                        <td
                          key={`${rIdx}-${normH}`}
                          onDoubleClick={() => canEdit && beginInlineEdit(rIdx, normH, val)}
                          className={`group/cell py-2 px-4 whitespace-nowrap ${
                            rightAlign ? 'text-right' : 'text-left'
                          } ${
                            isExcluded
                              ? 'line-through text-slate-400'
                              : isErrorMarker
                              ? 'bg-rose-50 text-rose-700 font-semibold'
                              : isManualOverride
                              ? 'bg-blue-50 text-blue-700 font-semibold'
                              : diff
                              ? 'bg-emerald-50/50 text-emerald-800'
                              : 'text-slate-900'
                          } ${canEdit ? 'cursor-text' : ''}`}
                        >
                          {isEditingThis ? (
                            <input
                              type="text"
                              autoFocus
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onBlur={commitInlineEdit}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit();
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  cancelInlineEdit();
                                }
                              }}
                              className="w-full min-w-[110px] rounded border border-blue-500 bg-white px-2 py-0.5 font-mono text-xs text-slate-900 focus:outline-none shadow-xs"
                            />
                          ) : (
                            <div
                              className={`flex items-center gap-2 ${
                                rightAlign ? 'justify-end' : ''
                              }`}
                            >
                              {renderFormattedCellValue(normH, val, row, isSavingThis, isExcluded)}
                              {isManualOverride && !isSavingThis && (
                                <span className="rounded bg-blue-100 border border-blue-200 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-blue-700">
                                  [Manual Override]
                                </span>
                              )}
                              {isFormulaRepaired && !isManualOverride && !isSavingThis && (
                                <span className="rounded bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-emerald-800">
                                  [Auto-Repaired]
                                </span>
                              )}
                              {diff && !isErrorMarker && !isSavingThis && (
                                <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                                  <ArrowRight className="h-2.5 w-2.5" />
                                  <span className="line-through">{diff.rawValue || '—'}</span>
                                </span>
                              )}
                              {canEdit && !isSavingThis && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    beginInlineEdit(rIdx, normH, val);
                                  }}
                                  className="opacity-0 group-hover/cell:opacity-100 text-blue-600 hover:text-blue-800 transition-opacity cursor-pointer"
                                  title="Edit cell value"
                                  aria-label={`Edit Row ${rIdx + 1} ${normH}`}
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              )}
                            </div>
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
      )}

      {filteredRowIndices.length === 0 && viewMode !== 'schema' && (
        <div className="py-10 text-center text-xs text-slate-500">
          No rows match your current filter.
        </div>
      )}

      {viewMode !== 'schema' && filteredRowIndices.length > PAGE_SIZE && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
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
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums font-semibold text-slate-900">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
