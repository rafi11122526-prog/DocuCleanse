import { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeftRight,
  BarChart3,
  Calendar,
  Coins,
  Database,
  Layers,
  Minimize2,
  PieChart,
  Presentation,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { CleanJob } from '../types';

const DEFAULT_USD_FX_RATES: Record<string, number> = {
  USD: 1,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.73,
  AUD: 0.65,
  NZD: 0.6,
  CHF: 1.13,
  JPY: 0.0067,
  INR: 0.012,
  PKR: 0.0036,
  SGD: 0.74,
  HKD: 0.13,
  AED: 0.272,
  SAR: 0.267,
};

export type ChartViewType = 'bar' | 'donut' | 'anomalies' | 'trend';
export type AggregationMode = 'sum' | 'avg' | 'count';

interface DataVisualizerProps {
  job: CleanJob;
  excludedRowIndices?: Set<number>;
}

interface AggregatedDatum {
  label: string;
  value: number;
  count: number;
  color: string;
  gradient: string;
}

interface TrendPoint {
  date: string;
  timestamp: number;
  displayDate: string;
  shortDate: string;
  value: number;
  count: number;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function parseTrendDateInfo(raw: string): {
  iso: string;
  timestamp: number;
  displayDate: string;
  shortDate: string;
} | null {
  const s = raw.trim();
  if (!s) return null;

  let year: number | null = null;
  let month: number | null = null;
  let day: number | null = null;

  const isoMatch = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    const mdyMatch = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (mdyMatch) {
      const p1 = Number(mdyMatch[1]);
      const p2 = Number(mdyMatch[2]);
      year = mdyMatch[3].length === 2 ? 2000 + Number(mdyMatch[3]) : Number(mdyMatch[3]);
      if (p1 > 12 && p2 <= 12) {
        day = p1;
        month = p2;
      } else {
        month = p1;
        day = p2;
      }
    }
  }

  if (year === null || month === null || day === null || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const timestamp = Date.UTC(year, month - 1, day);
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const mon = SHORT_MONTHS[month - 1];
  const dayStr = String(day).padStart(2, '0');
  return {
    iso,
    timestamp,
    displayDate: `${mon} ${dayStr}, ${year}`,
    shortDate: `${mon} ${dayStr}`,
  };
}

// High-contrast Executive Light Series Palette (Electric Blue, Emerald, Indigo, Cyan, Amber, Rose, Teal, Violet, Sky)
const SERIES_COLORS = [
  '#2563EB', // Electric Blue (USD)
  '#10B981', // Emerald (EUR)
  '#4F46E5', // Indigo (GBP)
  '#06B6D4', // Cyan
  '#D97706', // Amber
  '#E11D48', // Rose
  '#0D9488', // Teal
  '#7C3AED', // Violet
  '#0284C7', // Sky
];

const SERIES_GRADIENTS = [
  'linear-gradient(90deg, #2563EB 0%, #06B6D4 100%)', // Electric Blue -> Cyan (USD)
  'linear-gradient(90deg, #059669 0%, #10B981 100%)', // Emerald (EUR)
  'linear-gradient(90deg, #4F46E5 0%, #7C3AED 100%)', // Indigo -> Violet (GBP)
  'linear-gradient(90deg, #0284C7 0%, #06B6D4 100%)', // Sky -> Cyan
  'linear-gradient(90deg, #D97706 0%, #F59E0B 100%)', // Amber
  'linear-gradient(90deg, #E11D48 0%, #FB7185 100%)', // Rose
  'linear-gradient(90deg, #0D9488 0%, #14B8A6 100%)', // Teal
  'linear-gradient(90deg, #6D28D9 0%, #8B5CF6 100%)', // Violet
  'linear-gradient(90deg, #0369A1 0%, #0EA5E9 100%)', // Deep Sky
];

function resolveSeriesStyle(label: string, idx: number): { color: string; gradient: string } {
  const upper = label.trim().toUpperCase();
  if (upper === 'USD') {
    return {
      color: '#2563EB',
      gradient: 'linear-gradient(90deg, #2563EB 0%, #06B6D4 100%)',
    };
  }
  if (upper === 'EUR') {
    return {
      color: '#10B981',
      gradient: 'linear-gradient(90deg, #059669 0%, #10B981 100%)',
    };
  }
  if (upper === 'GBP') {
    return {
      color: '#4F46E5',
      gradient: 'linear-gradient(90deg, #4F46E5 0%, #7C3AED 100%)',
    };
  }
  return {
    color: SERIES_COLORS[idx % SERIES_COLORS.length],
    gradient: SERIES_GRADIENTS[idx % SERIES_GRADIENTS.length],
  };
}

/**
 * Computes clean round X-axis scale ticks (e.g. $0, $2,000, $4,000, $6,000)
 * so the bar chart always displays crisp reference gridlines and an explicit scale.
 */
function computeBarAxisScale(maxValue: number): { axisMax: number; ticks: number[] } {
  const safeMax = Math.max(maxValue, 1);
  const rawStep = safeMax / 3;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;

  let niceNormalized = 1;
  if (normalized <= 1) niceNormalized = 1;
  else if (normalized <= 2) niceNormalized = 2;
  else if (normalized <= 2.5) niceNormalized = 2.5;
  else if (normalized <= 5) niceNormalized = 5;
  else niceNormalized = 10;

  const step = niceNormalized * magnitude;
  const stepCount = Math.max(3, Math.ceil(safeMax / step));
  const axisMax = step * stepCount;
  const ticks: number[] = [];
  for (let i = 0; i <= stepCount; i++) {
    ticks.push(Number((step * i).toFixed(2)));
  }
  return { axisMax, ticks };
}

function detectCurrencyFromValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  if (/\bCAD\b|CA\$|(?:^|[\s(-])C\$/i.test(s)) return 'CAD';
  if (/\bAUD\b|AU\$|(?:^|[\s(-])A\$/i.test(s)) return 'AUD';
  if (/\bNZD\b|NZ\$/i.test(s)) return 'NZD';
  if (/\bSGD\b|SG\$|(?:^|[\s(-])S\$/i.test(s)) return 'SGD';
  if (/\bHKD\b|HK\$/i.test(s)) return 'HKD';
  if (/£|\bGBP\b/i.test(s)) return 'GBP';
  if (/€|\bEUR\b/i.test(s)) return 'EUR';
  if (/¥|\bJPY\b/i.test(s)) return 'JPY';
  if (/₹|\bINR\b/i.test(s)) return 'INR';
  if (/\bCHF\b/i.test(s)) return 'CHF';
  if (/\bPKR\b|\bRs\.?\b/i.test(s)) return 'PKR';
  if (/\bAED\b/i.test(s)) return 'AED';
  if (/\bSAR\b/i.test(s)) return 'SAR';
  if (/\bUSD\b|US\$|\$/i.test(s)) return 'USD';
  return null;
}

function currencyCodeToDisplayPrefix(code: string): string {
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

function parseNumericValue(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.startsWith('=') ||
    trimmed.startsWith('[ERROR') ||
    trimmed === '[MISSING]' ||
    trimmed.endsWith('%')
  ) {
    return null;
  }
  const isParenNeg = /^\(.*\)$/.test(trimmed);
  let cleaned = trimmed
    .replace(/([-(\s\u00A0]|^)(?:CA|AU|US|NZ|HK|SG|C|A|S)\$/gi, '$1')
    .replace(/\b(USD|EUR|GBP|CAD|AUD|JPY|CHF|NZD|SGD|HKD|PKR|INR|AED|SAR|RS\.?)\b/gi, '')
    .replace(/[$€£¥₹₩₽\s\u00A0()]/g, '');

  if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(cleaned) || /^-?\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else {
    cleaned = cleaned.replace(/,/g, '');
  }

  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return isParenNeg ? -Math.abs(num) : num;
}

function formatExecutiveCurrency(val: number, currencies: string[] = []): string {
  const safeVal = Number.isFinite(val) ? val : 0;
  const sign = safeVal < 0 ? '-' : '';
  const absFormatted = Math.abs(safeVal).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (currencies.length === 1) {
    const prefix = currencyCodeToDisplayPrefix(currencies[0]);
    return prefix.length === 1 ? `${sign}${prefix}${absFormatted}` : `${sign}${prefix} ${absFormatted}`;
  }
  return `${sign}${absFormatted}`;
}

function formatCurrencyWithCode(val: number, code: string): string {
  const sign = val < 0 ? '-' : '';
  const absFormatted = Math.abs(val).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const upper = code.toUpperCase();
  const symMap: Record<string, string> = {
    USD: '$',
    EUR: '€',
    GBP: '£',
    JPY: '¥',
    INR: '₹',
    CAD: 'CA$',
    AUD: 'A$',
  };
  const sym = symMap[upper];
  if (sym) {
    return `${upper} ${sign}${sym}${absFormatted}`;
  }
  return `${upper} ${sign}${absFormatted}`;
}

function formatMetricValue(
  val: number,
  isCurrency: boolean,
  mode: AggregationMode,
  currencies: string[] = []
): string {
  if (mode === 'count') {
    return Math.round(val).toLocaleString('en-US');
  }
  if (isCurrency) {
    const safeVal = Number.isFinite(val) ? val : 0;
    const sign = safeVal < 0 ? '-' : '';
    const absFormatted = Math.abs(safeVal).toLocaleString('en-US', {
      minimumFractionDigits: Math.abs(safeVal) >= 1000 ? 0 : 2,
      maximumFractionDigits: 2,
    });
    if (currencies.length === 1) {
      const prefix = currencyCodeToDisplayPrefix(currencies[0]);
      return prefix.length === 1 ? `${sign}${prefix}${absFormatted}` : `${sign}${prefix} ${absFormatted}`;
    }
    return `${sign}${absFormatted}`;
  }
  return val.toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
}

function formatAxisTickLabel(
  val: number,
  isCurrency: boolean,
  mode: AggregationMode,
  currencies: string[] = []
): string {
  if (mode === 'count') {
    return Math.round(val).toLocaleString('en-US');
  }
  const rounded = Math.round(val).toLocaleString('en-US');
  if (isCurrency) {
    const prefix =
      currencies.length === 1 ? currencyCodeToDisplayPrefix(currencies[0]) : '$';
    return prefix.length === 1 ? `${prefix}${rounded}` : `${prefix} ${rounded}`;
  }
  return rounded;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeDonutArc(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngle: number,
  endAngle: number
): string {
  const safeEnd = Math.min(endAngle, startAngle + 359.99);
  const startOuter = polarToCartesian(cx, cy, outerR, safeEnd);
  const endOuter = polarToCartesian(cx, cy, outerR, startAngle);
  const startInner = polarToCartesian(cx, cy, innerR, safeEnd);
  const endInner = polarToCartesian(cx, cy, innerR, startAngle);
  const largeArc = safeEnd - startAngle <= 180 ? '0' : '1';

  return [
    'M',
    startOuter.x,
    startOuter.y,
    'A',
    outerR,
    outerR,
    0,
    largeArc,
    0,
    endOuter.x,
    endOuter.y,
    'L',
    endInner.x,
    endInner.y,
    'A',
    innerR,
    innerR,
    0,
    largeArc,
    1,
    startInner.x,
    startInner.y,
    'Z',
  ].join(' ');
}

export function DataVisualizer({ job, excludedRowIndices }: DataVisualizerProps) {
  const [chartType, setChartType] = useState<ChartViewType>('bar');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [isBoardMode, setIsBoardMode] = useState(false);
  const [showFxPreview, setShowFxPreview] = useState(false);
  const [fxRates, setFxRates] = useState<Record<string, number>>(() => ({
    ...DEFAULT_USD_FX_RATES,
  }));

  useEffect(() => {
    if (!isBoardMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsBoardMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isBoardMode]);

  const detectedSchema = useMemo(() => {
    const numericCols: Array<{ header: string; isCurrency: boolean; priority: number }> = [];
    const dateCols: string[] = [];
    const categoricalCols: Array<{ header: string; score: number }> = [];

    const mappingLookup = new Map(
      job.schemaMappings.map((m) => [m.normalizedHeader, m.detectedType])
    );

    for (const header of job.cleanedHeaders) {
      const mappedType = mappingLookup.get(header);
      const lower = header.toLowerCase();
      if (lower === 'raw_amount') {
        continue;
      }

      const values = job.cleanedRows.map((r) => String(r[header] ?? '').trim());
      const nonEmpty = values.filter(
        (v) => v.length > 0 && !v.startsWith('[ERROR') && v !== '[MISSING]'
      );

      const dateMatches = nonEmpty.filter((v) => /^\d{4}-\d{2}-\d{2}/.test(v)).length;
      if (
        mappedType === 'date' ||
        /date|dt|renewal|created|timestamp/.test(lower) ||
        (nonEmpty.length > 0 && dateMatches / nonEmpty.length >= 0.6)
      ) {
        dateCols.push(header);
        continue;
      }

      const numericMatches = nonEmpty.filter((v) => parseNumericValue(v) !== null).length;
      const hasCurrencyValues = nonEmpty.some((v) => detectCurrencyFromValue(v) !== null);
      const isRateOrPct = /tax[\s_-]?rate|\brate\b|_rate|pct|percent/.test(lower);
      const isCurrencyName =
        !isRateOrPct &&
        (lower === 'normalized_amount' ||
          /\b(amount|amt|total|price|cost|mrr|revenue|fee|balance|spend|budget|salary|pay|wage|invoice|subtotal)\b|total_amount|unit_price|line_total/.test(
            lower
          ));
      const isCurrencyCol =
        !isRateOrPct &&
        lower !== 'currency_code' &&
        (mappedType === 'currency' || isCurrencyName || hasCurrencyValues);

      if (
        lower !== 'currency_code' &&
        (isCurrencyCol ||
          mappedType === 'number' ||
          (nonEmpty.length > 0 && numericMatches / nonEmpty.length >= 0.65))
      ) {
        const priority =
          lower === 'normalized_amount'
            ? 100
            : /total[\s_-]?amount|line[\s_-]?total|net[\s_-]?total|grand[\s_-]?total|\btotal\b|revenue|mrr/.test(
                lower
              ) && !isRateOrPct
            ? 85
            : isCurrencyCol && !/unit[\s_-]?price|unit[\s_-]?cost/.test(lower)
            ? 70
            : isCurrencyCol
            ? 50
            : 20;
        numericCols.push({
          header,
          isCurrency: isCurrencyCol,
          priority,
        });
        continue;
      }

      if (mappedType === 'phone' || mappedType === 'email' || /phone|email|note|id$/.test(lower)) {
        continue;
      }

      const distinct = new Set(nonEmpty).size;
      if (distinct >= 1) {
        let score = 1;
        if (lower === 'currency_code') {
          score += 6;
        } else if (/category|cat|department|dept|region|status|stat|type|method|role|stage|country|city|team|tier|currency/.test(lower)) {
          score += 5;
        } else if (/vendor|merchant|payee|client|company|product|warehouse|owner|manager/.test(lower)) {
          score += 3;
        }
        if (distinct >= 2 && distinct <= 12) {
          score += 3;
        }
        categoricalCols.push({ header, score });
      }
    }

    numericCols.sort((a, b) => b.priority - a.priority);
    categoricalCols.sort((a, b) => b.score - a.score);

    const fallbackCategories =
      categoricalCols.length > 0
        ? categoricalCols.map((c) => c.header)
        : job.cleanedHeaders.filter(
            (h) => h !== 'raw_amount' && !numericCols.some((n) => n.header === h) && !dateCols.includes(h)
          );

    const hasFinancialColumn = numericCols.some((c) => c.isCurrency);

    return {
      numericCols,
      dateCols,
      categoricalCols:
        fallbackCategories.length > 0 ? fallbackCategories : job.cleanedHeaders,
      hasFinancialColumn,
    };
  }, [job]);

  const executiveKpis = useMemo(() => {
    const headers = job.cleanedHeaders;
    const rawHeaders = job.rawHeaders;

    const findHeader = (list: string[], regex: RegExp, exclude?: RegExp): string =>
      list.find((h) => regex.test(h) && (!exclude || !exclude.test(h))) || '';

    const normalizedAmtCol = headers.includes('normalized_amount') ? 'normalized_amount' : '';
    const explicitTotalCol = findHeader(
      headers,
      /^(total[\s_-]?amount|line[\s_-]?total|net[\s_-]?total|grand[\s_-]?total|total|amount|revenue|monthly_recurring_revenue|mrr|balance)$/i,
      /raw_amount|unit[\s_-]?price|tax|rate|qty|quantity/i
    );
    const partialTotalCol = findHeader(
      headers,
      /(total|amount|revenue|mrr|balance|subtotal|net_sales)/i,
      /raw_amount|unit[\s_-]?price|tax|rate|qty|quantity/i
    );

    const qtyCol = findHeader(
      headers,
      /\b(qty|quantity|units)\b|qty_sold|quantity_sold|units_sold/i
    );
    const rawQtyCol = findHeader(
      rawHeaders,
      /\b(qty|quantity|units)\b|qty_sold|quantity_sold|units_sold/i
    );
    const unitPriceCol = findHeader(
      headers,
      /\b(unit[\s_-]?price|unit[\s_-]?cost|price)\b/i,
      /total|tax|discount|rate/i
    );
    const rawUnitPriceCol = findHeader(
      rawHeaders,
      /\b(unit[\s_-]?price|unit[\s_-]?cost|price)\b/i,
      /total|tax|discount|rate/i
    );

    const candidateTotalCols = Array.from(
      new Set(
        [
          normalizedAmtCol,
          job.auditMetadata?.primaryAmountColumn || '',
          explicitTotalCol,
          partialTotalCol,
          detectedSchema.numericCols.find(
            (n) => n.isCurrency && !/unit[\s_-]?price|unit[\s_-]?cost/i.test(n.header)
          )?.header || '',
        ].filter(Boolean)
      )
    );

    const primaryCol =
      candidateTotalCols[0] ||
      detectedSchema.numericCols.find((n) => n.isCurrency)?.header ||
      detectedSchema.numericCols[0]?.header ||
      '';

    let grossInflow = 0;
    let netTotal = 0;
    let negativeExposure = 0;
    let computedInputSum = 0;
    const currencySet = new Set<string>(job.auditMetadata?.detectedCurrencies ?? []);
    const currencyPositiveTotals = new Map<string, number>();
    const currencyNegativeTotals = new Map<string, number>();

    const rawTotalKey = findHeader(
      rawHeaders,
      /(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|mrr|balance)/i,
      /unit[\s_-]?price|tax|rate/i
    );

    const excludedCount = excludedRowIndices?.size ?? 0;
    const rowCount = Math.max(job.cleanedRows.length, job.rawRows.length);
    for (let i = 0; i < rowCount; i++) {
      const cleanRow = job.cleanedRows[i] || {};
      const rawRow = job.rawRows[i] || {};

      if (rawTotalKey) {
        const rawNum = parseNumericValue(rawRow[rawTotalKey]);
        if (rawNum !== null) computedInputSum += rawNum;
      }

      if (excludedRowIndices?.has(i)) continue;

      let rowAmount: number | null = null;
      let sawExplicitZero = false;
      for (const col of candidateTotalCols) {
        const parsed = parseNumericValue(cleanRow[col]);
        if (parsed !== null) {
          if (parsed !== 0) {
            rowAmount = parsed;
            break;
          }
          sawExplicitZero = true;
        }
      }

      const qtyVal =
        (qtyCol ? parseNumericValue(cleanRow[qtyCol]) : null) ??
        (rawQtyCol ? parseNumericValue(rawRow[rawQtyCol]) : null);
      const unitPriceVal =
        (unitPriceCol ? parseNumericValue(cleanRow[unitPriceCol]) : null) ??
        (rawUnitPriceCol ? parseNumericValue(rawRow[rawUnitPriceCol]) : null);

      if (qtyVal !== null && unitPriceVal !== null) {
        const computedLine = Number((qtyVal * unitPriceVal).toFixed(2));
        if (rowAmount === null && computedLine !== 0) {
          rowAmount = computedLine;
        } else if (rowAmount === null && !sawExplicitZero) {
          rowAmount = computedLine;
        }
      }

      if (rowAmount === null && rawTotalKey) {
        const rawParsed = parseNumericValue(rawRow[rawTotalKey]);
        if (rawParsed !== null && rawParsed !== 0) {
          rowAmount = rawParsed;
        }
      }

      if (rowAmount === null && primaryCol) {
        rowAmount = parseNumericValue(cleanRow[primaryCol]);
      }
      if (rowAmount === null && sawExplicitZero) {
        rowAmount = 0;
      }

      let rowCurrency: string | null = null;
      const curField = String(cleanRow.currency_code ?? '').trim().toUpperCase();
      if (curField && curField !== 'N/A') {
        rowCurrency = curField;
      } else {
        for (const col of candidateTotalCols) {
          const c = detectCurrencyFromValue(cleanRow[col]);
          if (c) {
            rowCurrency = c;
            break;
          }
        }
        if (!rowCurrency && unitPriceCol) {
          rowCurrency = detectCurrencyFromValue(cleanRow[unitPriceCol]);
        }
        if (!rowCurrency && rawTotalKey) {
          rowCurrency = detectCurrencyFromValue(rawRow[rawTotalKey]);
        }
        if (!rowCurrency && rawUnitPriceCol) {
          rowCurrency = detectCurrencyFromValue(rawRow[rawUnitPriceCol]);
        }
      }

      if (rowCurrency) {
        currencySet.add(rowCurrency);
      }

      if (rowAmount !== null) {
        netTotal += rowAmount;
        if (rowAmount > 0) {
          grossInflow += rowAmount;
          if (rowCurrency) {
            currencyPositiveTotals.set(
              rowCurrency,
              Number(((currencyPositiveTotals.get(rowCurrency) ?? 0) + rowAmount).toFixed(2))
            );
          }
        } else if (rowAmount < 0) {
          negativeExposure += Math.abs(rowAmount);
          if (rowCurrency) {
            currencyNegativeTotals.set(
              rowCurrency,
              Number(((currencyNegativeTotals.get(rowCurrency) ?? 0) + Math.abs(rowAmount)).toFixed(2))
            );
          }
        }
      }
    }

    const allCurrencyKeys = Array.from(
      new Set([...currencyPositiveTotals.keys(), ...currencyNegativeTotals.keys()])
    );
    const currencyBreakdown = allCurrencyKeys
      .map((code) => ({
        code,
        total: currencyPositiveTotals.get(code) ?? 0,
        negativeTotal: currencyNegativeTotals.get(code) ?? 0,
      }))
      .sort((a, b) => b.total - a.total);

    const uniqueEntityCol =
      job.cleanedHeaders.find((h) =>
        /(student|employee|emp|member|client|customer|person|assignee|full[\s_-]?name|name|email|entity)/i.test(
          h
        )
      ) ||
      job.cleanedHeaders.find((h) => /\bid\b|_id$/i.test(h)) ||
      detectedSchema.categoricalCols[0] ||
      job.cleanedHeaders[0] ||
      '';
    const uniqueEntitySet = new Set<string>();
    if (uniqueEntityCol) {
      for (let i = 0; i < job.cleanedRows.length; i++) {
        if (excludedRowIndices?.has(i)) continue;
        const row = job.cleanedRows[i];
        const val = String(row[uniqueEntityCol] ?? '').trim();
        if (val && val !== '[MISSING]') {
          uniqueEntitySet.add(val.toLowerCase());
        }
      }
    }
    const uniqueEntitiesCount = uniqueEntitySet.size;

    let formulaRepairValue = 0;
    if (job.auditMetadata?.leakageRecoveredValue === undefined) {
      for (const diff of job.cellDiffs) {
        if (diff.changeType === 'formula_error') {
          const parsed = parseNumericValue(diff.cleanedValue);
          if (parsed !== null) {
            formulaRepairValue += Math.abs(parsed);
          }
        }
      }
    }

    const leakageValue =
      job.auditMetadata?.leakageRecoveredValue !== undefined &&
      (job.auditMetadata.leakageRecoveredValue > 0 || (formulaRepairValue === 0 && negativeExposure === 0))
        ? job.auditMetadata.leakageRecoveredValue
        : Number((formulaRepairValue + negativeExposure).toFixed(2));

    const effectiveLeakageOrRefunds = Math.max(leakageValue, negativeExposure);
    const roundedGross = Number(grossInflow.toFixed(2));
    const netVarianceInflow = Number((roundedGross - effectiveLeakageOrRefunds).toFixed(2));

    const activeConfidenceHeaders = job.cleanedHeaders.filter((h) => h !== 'raw_amount');
    const totalCells = Math.max(
      1,
      job.cleanedRows.length * Math.max(1, activeConfidenceHeaders.length)
    );
    const unresolvedCount = job.cleanedRows.reduce(
      (acc, row) =>
        acc +
        activeConfidenceHeaders.filter((h) => /^\[ERROR:/i.test(String(row[h] ?? '').trim()))
          .length,
      0
    );
    const computedConfidence =
      unresolvedCount === 0
        ? 100.0
        : Number(
            Math.max(0, Math.min(100, ((totalCells - unresolvedCount) / totalCells) * 100)).toFixed(1)
          );
    const storedScore = job.auditMetadata?.reconciliationConfidenceScore;
    const confidenceScore =
      unresolvedCount === 0
        ? 100.0
        : storedScore !== undefined && Math.abs(storedScore - computedConfidence) <= 1.0
        ? storedScore
        : computedConfidence;

    const criticalFinancialCount = job.anomalies.filter((a) => a.severity === 'critical').length;
    const roundedNet = Number(netTotal.toFixed(2));
    const resolvedOutputSum =
      excludedCount > 0
        ? roundedNet
        : job.auditMetadata && (job.auditMetadata.outputSum !== 0 || roundedNet === 0)
        ? job.auditMetadata.outputSum
        : roundedNet;
    const resolvedInputSum =
      job.auditMetadata && (job.auditMetadata.inputSum !== 0 || computedInputSum === 0)
        ? job.auditMetadata.inputSum
        : Number(computedInputSum.toFixed(2));
    const resolvedVariance =
      excludedCount > 0
        ? Number((resolvedOutputSum - resolvedInputSum).toFixed(2))
        : job.auditMetadata && (job.auditMetadata.outputSum !== 0 || roundedNet === 0)
        ? job.auditMetadata.reconciledVariance
        : Number((resolvedOutputSum - resolvedInputSum).toFixed(2));
    const activeRowsCount = Math.max(0, job.cleanedRows.length - excludedCount);

    return {
      hasFinancialColumn: detectedSchema.hasFinancialColumn,
      grossInflow: roundedGross,
      netTotal: roundedNet,
      netVarianceInflow,
      leakageValue: Number(effectiveLeakageOrRefunds.toFixed(2)),
      confidenceScore,
      currencies: Array.from(currencySet),
      currencyBreakdown,
      uniqueEntitiesCount,
      uniqueEntityCol,
      primaryCol,
      criticalFinancialCount,
      rowsIngested: job.auditMetadata?.rowsIngested ?? job.rowCount,
      rowsCleaned: excludedCount > 0 ? activeRowsCount : job.auditMetadata?.rowsCleaned ?? job.rowCount,
      excludedCount,
      rowChecksumMatch: excludedCount > 0 ? true : job.auditMetadata?.rowChecksumMatch ?? true,
      reconciledVariance: resolvedVariance,
      inputSum: resolvedInputSum,
      outputSum: resolvedOutputSum,
      timestampUtc: (() => {
        const rawTs = job.auditMetadata?.timestampUtc ?? job.createdAt;
        if (rawTs.endsWith(' UTC')) return rawTs;
        const dt = new Date(rawTs);
        return Number.isNaN(dt.getTime())
          ? `${rawTs} UTC`
          : `${dt.toISOString().replace('T', ' ').slice(0, 19)} UTC`;
      })(),
      fileHashPreview: job.auditMetadata?.fileHashSha256
        ? `${job.auditMetadata.fileHashSha256.slice(0, 12)}…${job.auditMetadata.fileHashSha256.slice(-8)}`
        : 'Legacy Record',
    };
  }, [
    job,
    excludedRowIndices,
    detectedSchema.numericCols,
    detectedSchema.categoricalCols,
    detectedSchema.hasFinancialColumn,
  ]);

  const [selectedCategory, setSelectedCategory] = useState<string>(
    detectedSchema.categoricalCols[0] || job.cleanedHeaders[0] || ''
  );
  const [selectedNumeric, setSelectedNumeric] = useState<string>(
    detectedSchema.numericCols[0]?.header || ''
  );
  const [aggregation, setAggregation] = useState<AggregationMode>(
    detectedSchema.numericCols.length > 0 ? 'sum' : 'count'
  );

  useEffect(() => {
    setSelectedCategory(detectedSchema.categoricalCols[0] || job.cleanedHeaders[0] || '');
    const firstNum = detectedSchema.numericCols[0]?.header || '';
    setSelectedNumeric(firstNum);
    setAggregation(firstNum ? 'sum' : 'count');
    setHoveredIndex(null);
  }, [job.id, detectedSchema, job.cleanedHeaders]);

  const effectiveCategory = detectedSchema.categoricalCols.includes(selectedCategory)
    ? selectedCategory
    : detectedSchema.categoricalCols[0] || job.cleanedHeaders[0] || '';

  const effectiveNumeric = detectedSchema.numericCols.some((n) => n.header === selectedNumeric)
    ? selectedNumeric
    : detectedSchema.numericCols[0]?.header || '';

  const activeNumericMeta = useMemo(
    () => detectedSchema.numericCols.find((n) => n.header === effectiveNumeric),
    [detectedSchema.numericCols, effectiveNumeric]
  );

  const effectiveAggregation: AggregationMode =
    !effectiveNumeric || aggregation === 'count' ? 'count' : aggregation;
  const isCurrencyMetric =
    effectiveAggregation !== 'count' && Boolean(activeNumericMeta?.isCurrency);

  const activeDateCol = detectedSchema.dateCols[0] || '';
  const chronologicalActiveRows = useMemo(() => {
    const filtered = job.cleanedRows.filter((_, idx) => !excludedRowIndices?.has(idx));
    if (!activeDateCol) return filtered;
    return [...filtered].sort((a, b) => {
      const ta = parseTrendDateInfo(String(a[activeDateCol] ?? ''))?.timestamp ?? Number.MAX_SAFE_INTEGER;
      const tb = parseTrendDateInfo(String(b[activeDateCol] ?? ''))?.timestamp ?? Number.MAX_SAFE_INTEGER;
      return ta - tb;
    });
  }, [job.cleanedRows, excludedRowIndices, activeDateCol]);

  const groupedData = useMemo<AggregatedDatum[]>(() => {
    if (!effectiveCategory) return [];

    const buckets = new Map<string, { sum: number; count: number }>();
    for (const row of chronologicalActiveRows) {
      const rawGroup = String(row[effectiveCategory] ?? '').trim();
      const label =
        !rawGroup || rawGroup === '[MISSING]' ? 'Unspecified' : rawGroup;

      const entry = buckets.get(label) || { sum: 0, count: 0 };
      entry.count += 1;

      if (effectiveAggregation !== 'count' && effectiveNumeric) {
        const num = parseNumericValue(row[effectiveNumeric]);
        if (num !== null) {
          entry.sum += num;
        }
      }
      buckets.set(label, entry);
    }

    const items = Array.from(buckets.entries()).map(([label, stats]) => {
      const val =
        effectiveAggregation === 'count'
          ? stats.count
          : effectiveAggregation === 'avg'
          ? stats.sum / Math.max(1, stats.count)
          : stats.sum;
      return {
        label,
        value: Number(val.toFixed(2)),
        count: stats.count,
      };
    });

    items.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    return items.slice(0, 9).map((item, idx) => {
      const style = resolveSeriesStyle(item.label, idx);
      return {
        ...item,
        color: style.color,
        gradient: style.gradient,
      };
    });
  }, [chronologicalActiveRows, effectiveCategory, effectiveNumeric, effectiveAggregation]);

  const totalGroupedValue = useMemo(
    () => groupedData.reduce((acc, d) => acc + Math.max(0, d.value), 0),
    [groupedData]
  );

  const trendData = useMemo<TrendPoint[]>(() => {
    if (!activeDateCol) return [];
    const buckets = new Map<
      string,
      { timestamp: number; displayDate: string; shortDate: string; sum: number; count: number }
    >();

    for (const row of chronologicalActiveRows) {
      const dtInfo = parseTrendDateInfo(String(row[activeDateCol] ?? ''));
      if (!dtInfo) continue;
      const entry = buckets.get(dtInfo.iso) || {
        timestamp: dtInfo.timestamp,
        displayDate: dtInfo.displayDate,
        shortDate: dtInfo.shortDate,
        sum: 0,
        count: 0,
      };
      entry.count += 1;
      if (effectiveAggregation !== 'count' && effectiveNumeric) {
        const num = parseNumericValue(row[effectiveNumeric]);
        if (num !== null) entry.sum += num;
      }
      buckets.set(dtInfo.iso, entry);
    }

    return Array.from(buckets.entries())
      .sort(([, a], [, b]) => a.timestamp - b.timestamp)
      .map(([date, stats]) => ({
        date,
        timestamp: stats.timestamp,
        displayDate: stats.displayDate,
        shortDate: stats.shortDate,
        count: stats.count,
        value: Number(
          (effectiveAggregation === 'count'
            ? stats.count
            : effectiveAggregation === 'avg'
            ? stats.sum / Math.max(1, stats.count)
            : stats.sum
          ).toFixed(2)
        ),
      }));
  }, [activeDateCol, chronologicalActiveRows, effectiveAggregation, effectiveNumeric]);

  const anomalyStats = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let fixed = 0;
    const byCategory = new Map<string, { count: number; severity: 'critical' | 'warning' | 'fixed' }>();

    for (const a of job.anomalies) {
      if (a.severity === 'critical') critical++;
      else if (a.severity === 'warning') warning++;
      else fixed++;

      const prev = byCategory.get(a.category);
      if (prev) {
        prev.count += 1;
      } else {
        byCategory.set(a.category, { count: 1, severity: a.severity });
      }
    }

    const severities: AggregatedDatum[] = [
      {
        label: 'Critical Errors',
        value: critical,
        count: critical,
        color: '#E11D48',
        gradient: 'linear-gradient(90deg, #E11D48 0%, #FB7185 100%)',
      },
      {
        label: 'Warnings & Duplicates',
        value: warning,
        count: warning,
        color: '#D97706',
        gradient: 'linear-gradient(90deg, #D97706 0%, #F59E0B 100%)',
      },
      {
        label: 'Auto-Repaired Fields',
        value: fixed,
        count: fixed,
        color: '#059669',
        gradient: 'linear-gradient(90deg, #059669 0%, #10B981 100%)',
      },
    ].filter((s) => s.value > 0);

    const categories = Array.from(byCategory.entries())
      .map(([category, info]) => ({ category, ...info }))
      .sort((a, b) => b.count - a.count);

    return {
      total: job.anomalies.length,
      severities,
      categories,
    };
  }, [job.anomalies]);

  const barScale = useMemo(() => {
    const rawMax = Math.max(...groupedData.map((d) => Math.abs(d.value)), 0);
    return computeBarAxisScale(rawMax);
  }, [groupedData]);

  const isMultiCurrency =
    executiveKpis.currencyBreakdown.length > 1 || executiveKpis.currencies.length > 1;
  const displayCurrencyCodes =
    executiveKpis.currencyBreakdown.length > 0
      ? executiveKpis.currencyBreakdown.map((c) => c.code)
      : executiveKpis.currencies;

  const executiveKpiStrip = executiveKpis.hasFinancialColumn ? (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
      {/* KPI 1: Total Revenue / Gross Inflow */}
      <div
        className={`rounded-xl border border-slate-200 bg-white shadow-sm ${
          isBoardMode ? 'p-6' : 'p-4'
        }`}
      >
        <div className="flex items-start justify-between gap-2 text-xs font-medium text-slate-600">
          <div className="min-w-0">
            <div>Total Revenue / Gross Inflow</div>
            {isMultiCurrency && (
              <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                Unconverted Multi-Currency Face Value ({displayCurrencyCodes.join(' · ')})
              </div>
            )}
          </div>
          <Coins className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums text-slate-900 ${
            isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'
          }`}
        >
          {formatExecutiveCurrency(executiveKpis.grossInflow, executiveKpis.currencies)}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600 tabular-nums">
          <span>
            Net Variance / Inflow{isMultiCurrency ? ' (Unconverted)' : ''}:{' '}
            <strong className="font-mono font-semibold text-slate-900">
              {formatExecutiveCurrency(executiveKpis.netVarianceInflow, executiveKpis.currencies)}
            </strong>
          </span>
          {executiveKpis.currencies.length === 1 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px] font-semibold text-blue-700">
                {executiveKpis.currencies[0]}
              </span>
            </>
          )}
        </div>
        {executiveKpis.currencyBreakdown.length > 1 && (
          <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Isolated Currency Subtotals (No Cross-FX Mixing)
              </div>
              <button
                type="button"
                onClick={() => setShowFxPreview((v) => !v)}
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  showFxPreview
                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" />
                <span>{showFxPreview ? 'Hide Spot FX' : 'Spot FX (USD)'}</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {executiveKpis.currencyBreakdown.map((c) => {
                const badgeCls =
                  c.code.toUpperCase() === 'USD'
                    ? 'border-blue-200 bg-blue-50 text-blue-800'
                    : c.code.toUpperCase() === 'EUR'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-indigo-200 bg-indigo-50 text-indigo-800';
                return (
                  <span
                    key={c.code}
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${badgeCls}`}
                  >
                    {formatCurrencyWithCode(c.total, c.code)}
                  </span>
                );
              })}
            </div>
            {showFxPreview && (() => {
              const convertedGrossUsd = executiveKpis.currencyBreakdown.reduce((acc, c) => {
                const rate = fxRates[c.code.toUpperCase()] ?? 1;
                return acc + c.total * rate;
              }, 0);
              const convertedNegUsd = executiveKpis.currencyBreakdown.reduce((acc, c) => {
                const rate = fxRates[c.code.toUpperCase()] ?? 1;
                return acc + c.negativeTotal * rate;
              }, 0);
              const convertedNetUsd = convertedGrossUsd - convertedNegUsd;
              return (
                <div className="border-t border-slate-200 pt-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                      Est. Consolidated USD
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                      $
                      {convertedGrossUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}{' '}
                      <span className="text-[10px] font-normal text-slate-500">
                        (Net $
                        {convertedNetUsd.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                        )
                      </span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {executiveKpis.currencyBreakdown
                      .filter((c) => c.code.toUpperCase() !== 'USD')
                      .map((c) => {
                        const code = c.code.toUpperCase();
                        const rateVal = fxRates[code] ?? 1;
                        return (
                          <label
                            key={code}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-mono text-slate-700"
                          >
                            <span className="text-blue-700 font-semibold">1 {code}=</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0.0001"
                              value={rateVal}
                              onChange={(e) => {
                                const parsed = Number(e.target.value);
                                if (Number.isFinite(parsed) && parsed > 0) {
                                  setFxRates((prev) => ({ ...prev, [code]: parsed }));
                                }
                              }}
                              className="w-14 bg-transparent text-right text-slate-900 focus:outline-none tabular-nums"
                              aria-label={`${code} to USD exchange rate`}
                            />
                            <span>USD</span>
                          </label>
                        );
                      })}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    Preview Only — Audit Exports Remain Unconverted by ISO-4217
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </div>

      {/* KPI 2: Identified Leakage / Anomaly Value */}
      <div
        className={`rounded-xl border bg-white shadow-sm ${
          executiveKpis.leakageValue > 0 ? 'border-amber-200' : 'border-slate-200'
        } ${isBoardMode ? 'p-6' : 'p-4'}`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
          <span>Identified Leakage / Anomaly Value</span>
          <AlertOctagon
            className={`h-4 w-4 shrink-0 ${
              executiveKpis.leakageValue > 0 ? 'text-rose-600' : 'text-emerald-600'
            }`}
          />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums ${
            executiveKpis.leakageValue > 0 ? 'text-amber-700' : 'text-emerald-600'
          } ${isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'}`}
        >
          {formatExecutiveCurrency(executiveKpis.leakageValue, executiveKpis.currencies)}
        </div>
        <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
          {executiveKpis.leakageValue > 0
            ? `Recovered from formula repairs & negative balances (${executiveKpis.criticalFinancialCount} critical flags)`
            : 'Zero formula leakage or negative balance exposure detected'}
        </div>
      </div>

      {/* KPI 3: Reconciliation Confidence Score */}
      <div
        className={`rounded-xl border border-slate-200 bg-white shadow-sm ${
          isBoardMode ? 'p-6' : 'p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
          <span>Reconciliation Confidence Score</span>
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums text-emerald-600 ${
            isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'
          }`}
        >
          {executiveKpis.confidenceScore.toFixed(1)}% Cleaned
        </div>
        <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
          Checksum {executiveKpis.rowsIngested}/{executiveKpis.rowsCleaned} rows
          {executiveKpis.excludedCount > 0
            ? ` (${executiveKpis.excludedCount} duplicate${executiveKpis.excludedCount > 1 ? 's' : ''} excluded)`
            : ` · ${executiveKpis.rowChecksumMatch ? 'Verified Match' : 'Variance Flagged'}`}
        </div>
      </div>
    </div>
  ) : (
    /* Non-Financial Dataset Adaptive KPI Strip */
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
      <div
        className={`rounded-xl border border-slate-200 bg-white shadow-sm ${
          isBoardMode ? 'p-6' : 'p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
          <span>Total Records Ingested</span>
          <Database className="h-4 w-4 text-blue-600 shrink-0" />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums text-slate-900 ${
            isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'
          }`}
        >
          {executiveKpis.rowsIngested.toLocaleString('en-US')}
        </div>
        <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
          {executiveKpis.rowsCleaned.toLocaleString('en-US')} normalized · {job.cleanedHeaders.length} columns
        </div>
      </div>

      <div
        className={`rounded-xl border border-slate-200 bg-white shadow-sm ${
          isBoardMode ? 'p-6' : 'p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
          <span>Unique Entities</span>
          <Layers className="h-4 w-4 text-indigo-600 shrink-0" />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums text-slate-900 ${
            isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'
          }`}
        >
          {executiveKpis.uniqueEntitiesCount.toLocaleString('en-US')}
        </div>
        <div className="mt-1.5 text-xs text-slate-600 truncate">
          Distinct records in{' '}
          <span className="font-mono font-semibold text-blue-700">
            {executiveKpis.uniqueEntityCol || effectiveCategory || 'primary field'}
          </span>
        </div>
      </div>

      <div
        className={`rounded-xl border border-slate-200 bg-white shadow-sm ${
          isBoardMode ? 'p-6' : 'p-4'
        }`}
      >
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-600">
          <span>Reconciliation Confidence Score</span>
          <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
        </div>
        <div
          className={`mt-2 font-mono font-bold tabular-nums text-emerald-600 ${
            isBoardMode ? 'text-3xl tracking-tight' : 'text-2xl'
          }`}
        >
          {executiveKpis.confidenceScore.toFixed(1)}% Cleaned
        </div>
        <div className="mt-1.5 text-xs text-slate-600 tabular-nums">
          Checksum {executiveKpis.rowsIngested}/{executiveKpis.rowsCleaned} rows ·{' '}
          {executiveKpis.rowChecksumMatch ? 'Verified Match' : 'Variance Flagged'}
        </div>
      </div>
    </div>
  );

  const effectiveChartType: ChartViewType =
    chartType === 'trend' && detectedSchema.dateCols.length === 0 ? 'bar' : chartType;

  const chartPanel = (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Engagement Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-slate-700 font-medium">
          <Sparkles className="h-3.5 w-3.5 text-blue-600 shrink-0" />
          <span>
            Interactive Financial Analytics: Switch between Bar, Donut, Anomaly, or Trend views, or launch Board Presentation.
          </span>
        </div>
        {executiveKpis.excludedCount > 0 && (
          <span className="font-mono text-[11px] font-semibold text-amber-700 whitespace-nowrap">
            {executiveKpis.excludedCount} duplicate{executiveKpis.excludedCount > 1 ? 's' : ''} excluded from charts &amp; totals
          </span>
        )}
      </div>

      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              {
                id: 'bar' as const,
                label: 'Bar Chart',
                icon: BarChart3,
                activeCls: 'border-blue-300 bg-blue-50 text-blue-700 shadow-xs',
                idleCls: 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
                iconCls: 'text-blue-600',
              },
              {
                id: 'donut' as const,
                label: 'Pie / Donut',
                icon: PieChart,
                activeCls: 'border-emerald-300 bg-emerald-50 text-emerald-700 shadow-xs',
                idleCls: 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
                iconCls: 'text-emerald-600',
              },
              {
                id: 'anomalies' as const,
                label: 'Anomaly Distribution',
                icon: ShieldAlert,
                activeCls: 'border-amber-300 bg-amber-50 text-amber-800 shadow-xs',
                idleCls: 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
                iconCls: 'text-amber-600',
              },
              ...(detectedSchema.dateCols.length > 0
                ? [
                    {
                      id: 'trend' as const,
                      label: 'Trend / Line',
                      icon: TrendingUp,
                      activeCls: 'border-indigo-300 bg-indigo-50 text-indigo-700 shadow-xs',
                      idleCls: 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900',
                      iconCls: 'text-indigo-600',
                    },
                  ]
                : []),
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = effectiveChartType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setChartType(tab.id);
                  setHoveredIndex(null);
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? tab.activeCls : tab.idleCls
                }`}
              >
                <Icon className={`h-3.5 w-3.5 shrink-0 ${tab.iconCls}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Dynamic Column, Aggregation & Royal Violet/Gold Board Presentation CTA */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {effectiveChartType !== 'anomalies' && (
            <>
              {(effectiveChartType === 'bar' || effectiveChartType === 'donut') &&
                detectedSchema.categoricalCols.length > 0 && (
                  <label className="flex items-center gap-1.5 text-slate-600">
                    <span className="whitespace-nowrap">Group by</span>
                    <select
                      value={effectiveCategory}
                      onChange={(e) => {
                        setSelectedCategory(e.target.value);
                        setHoveredIndex(null);
                      }}
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      {detectedSchema.categoricalCols.map((col) => (
                        <option key={col} value={col}>
                          {col}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

              {detectedSchema.numericCols.length > 0 && (
                <label className="flex items-center gap-1.5 text-slate-600">
                  <span className="whitespace-nowrap">Metric</span>
                  <select
                    value={effectiveNumeric}
                    onChange={(e) => {
                      setSelectedNumeric(e.target.value);
                      setHoveredIndex(null);
                    }}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
                  >
                    {detectedSchema.numericCols.map((col) => (
                      <option key={col.header} value={col.header}>
                        {col.header}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {detectedSchema.numericCols.length > 0 && (
                <div className="flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                  {(
                    [
                      { id: 'sum' as const, label: 'Sum' },
                      { id: 'avg' as const, label: 'Avg' },
                      { id: 'count' as const, label: 'Count' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setAggregation(m.id);
                        setHoveredIndex(null);
                      }}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        effectiveAggregation === m.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {!isBoardMode && (
            <button
              type="button"
              onClick={() => setIsBoardMode(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 hover:from-violet-800 hover:to-indigo-900 px-3.5 text-xs font-semibold text-amber-300 shadow-sm transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Presentation className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span>Board Presentation</span>
            </button>
          )}
        </div>
      </div>

      {/* Chart Canvas Area */}
      <div className={isBoardMode ? 'p-7' : 'p-5'}>
        {/* 1. BAR CHART WITH EXPLICIT X-AXIS SCALE & GRIDLINES */}
        {effectiveChartType === 'bar' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing{' '}
                <span className="font-semibold text-slate-900">
                  {effectiveAggregation === 'count'
                    ? 'Row Frequency'
                    : `${effectiveAggregation === 'avg' ? 'Average' : 'Total'} ${effectiveNumeric}`}
                </span>{' '}
                grouped by{' '}
                <span className="font-mono font-semibold text-blue-700">
                  {effectiveCategory || 'group'}
                </span>
                {isCurrencyMetric && isMultiCurrency && (
                  <span className="ml-2 text-[11px] font-medium text-amber-700">
                    · Unconverted Multi-Currency Face Value ({displayCurrencyCodes.join(' · ')})
                  </span>
                )}
              </span>
              {hoveredIndex !== null && groupedData[hoveredIndex] && (
                <span className="font-mono tabular-nums font-semibold text-blue-700">
                  {groupedData[hoveredIndex].label} ·{' '}
                  {formatMetricValue(
                    groupedData[hoveredIndex].value,
                    isCurrencyMetric,
                    effectiveAggregation,
                    executiveKpis.currencies
                  )}{' '}
                  ({groupedData[hoveredIndex].count} rows)
                </span>
              )}
            </div>

            {groupedData.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500">
                No categorical values available to chart in this dataset.
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4">
                {/* Bar Rows with Vertical Reference Gridlines & Horizontal Dividers */}
                <div className="divide-y divide-slate-200/70">
                  {groupedData.map((item, idx) => {
                    const pct = Math.max(
                      2,
                      Math.min(100, (Math.abs(item.value) / barScale.axisMax) * 100)
                    );
                    const isHovered = hoveredIndex === idx;
                    const share =
                      totalGroupedValue > 0
                        ? ((Math.max(0, item.value) / totalGroupedValue) * 100).toFixed(1)
                        : '0.0';

                    return (
                      <div
                        key={item.label}
                        onMouseEnter={() => setHoveredIndex(idx)}
                        onMouseLeave={() => setHoveredIndex(null)}
                        className={`group grid grid-cols-12 items-center gap-3 px-2 py-2.5 transition-colors ${
                          isHovered ? 'bg-blue-50/70 rounded-lg' : 'hover:bg-white'
                        }`}
                      >
                        <div
                          className={`col-span-4 sm:col-span-3 truncate font-semibold text-slate-800 ${
                            isBoardMode ? 'text-sm' : 'text-xs'
                          }`}
                          title={item.label}
                        >
                          {item.label}
                        </div>

                        {/* Bar Track with Vertical Scale Gridlines */}
                        <div className="col-span-5 sm:col-span-6 relative">
                          {/* Vertical Dashed Reference Lines aligned with X-Axis Ticks */}
                          <div className="pointer-events-none absolute inset-0 flex justify-between">
                            {barScale.ticks.map((tk, tIdx) => (
                              <span
                                key={tk}
                                className={`h-full border-l ${
                                  tIdx === 0
                                    ? 'border-slate-300'
                                    : 'border-dashed border-slate-200'
                                }`}
                              />
                            ))}
                          </div>

                          <div
                            className={`relative z-10 w-full rounded-md bg-slate-100/80 border border-slate-200/80 overflow-hidden flex items-center ${
                              isBoardMode ? 'h-8' : 'h-6'
                            }`}
                          >
                            <div
                              className="h-full rounded-r-md transition-all duration-300 shadow-xs"
                              style={{
                                width: `${pct}%`,
                                background: item.gradient,
                                opacity: hoveredIndex !== null && !isHovered ? 0.4 : 1,
                              }}
                            />
                          </div>
                        </div>

                        <div
                          className={`col-span-3 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap ${
                            isBoardMode ? 'text-sm' : 'text-xs'
                          }`}
                        >
                          {formatMetricValue(
                            item.value,
                            isCurrencyMetric,
                            effectiveAggregation,
                            executiveKpis.currencies
                          )}
                          <span className="hidden sm:inline text-[11px] text-slate-500 ml-1.5 font-normal">
                            ({share}%)
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Explicit X-Axis Scale Row ($0, $2,000, $4,000, $6,000, etc.) */}
                <div className="mt-2 grid grid-cols-12 items-center gap-3 px-2 pt-2 border-t border-slate-200">
                  <div className="col-span-4 sm:col-span-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    X-Axis Scale
                  </div>
                  <div className="col-span-5 sm:col-span-6 flex items-center justify-between font-mono text-[10px] font-medium text-slate-500 tabular-nums">
                    {barScale.ticks.map((tk) => (
                      <span key={tk}>
                        {formatAxisTickLabel(
                          tk,
                          isCurrencyMetric,
                          effectiveAggregation,
                          executiveKpis.currencies
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="col-span-3 text-right text-[10px] font-medium text-slate-400">
                    Share (%)
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. PIE / DONUT CHART */}
        {effectiveChartType === 'donut' && (
          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-6">
            <div className="md:col-span-5 flex flex-col items-center justify-center relative">
              {groupedData.length === 0 || totalGroupedValue <= 0 ? (
                <div className="py-16 text-center text-xs text-slate-500">
                  No positive numeric or count values to display.
                </div>
              ) : (
                <div className={`relative ${isBoardMode ? 'w-72 h-72' : 'w-56 h-56'}`}>
                  <svg
                    viewBox="0 0 220 220"
                    className="w-full h-full overflow-visible"
                    role="img"
                    aria-label={`Donut distribution by ${effectiveCategory}`}
                  >
                    {(() => {
                      let angleCursor = 0;
                      return groupedData.map((slice, idx) => {
                        const positiveVal = Math.max(0, slice.value);
                        if (positiveVal === 0) return null;
                        const sliceAngle = (positiveVal / totalGroupedValue) * 360;
                        const startAngle = angleCursor;
                        const endAngle = angleCursor + sliceAngle;
                        angleCursor = endAngle;
                        const isHovered = hoveredIndex === idx;
                        const path = describeDonutArc(
                          110,
                          110,
                          isHovered ? 100 : 95,
                          65,
                          startAngle,
                          endAngle - (groupedData.length > 1 ? 1.5 : 0)
                        );
                        return (
                          <path
                            key={slice.label}
                            d={path}
                            fill={slice.color}
                            opacity={hoveredIndex !== null && !isHovered ? 0.4 : 1}
                            className="transition-all duration-200 cursor-pointer"
                            onMouseEnter={() => setHoveredIndex(idx)}
                            onMouseLeave={() => setHoveredIndex(null)}
                          />
                        );
                      });
                    })()}
                  </svg>

                  {/* Center Readout */}
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                    <span
                      className={`font-medium text-slate-500 truncate max-w-[120px] ${
                        isBoardMode ? 'text-xs' : 'text-[11px]'
                      }`}
                    >
                      {hoveredIndex !== null && groupedData[hoveredIndex]
                        ? groupedData[hoveredIndex].label
                        : 'Total'}
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums text-slate-900 ${
                        isBoardMode ? 'text-lg' : 'text-sm'
                      }`}
                    >
                      {hoveredIndex !== null && groupedData[hoveredIndex]
                        ? formatMetricValue(
                            groupedData[hoveredIndex].value,
                            isCurrencyMetric,
                            effectiveAggregation,
                            executiveKpis.currencies
                          )
                        : formatMetricValue(
                            totalGroupedValue,
                            isCurrencyMetric,
                            effectiveAggregation,
                            executiveKpis.currencies
                          )}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Interactive Legend */}
            <div className="md:col-span-7 divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
              {groupedData.map((slice, idx) => {
                const share =
                  totalGroupedValue > 0
                    ? ((Math.max(0, slice.value) / totalGroupedValue) * 100).toFixed(1)
                    : '0.0';
                const isHovered = hoveredIndex === idx;
                return (
                  <div
                    key={slice.label}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className={`flex items-center justify-between gap-3 transition-colors cursor-default ${
                      isBoardMode ? 'px-4 py-3 text-sm' : 'px-3.5 py-2.5 text-xs'
                    } ${isHovered ? 'bg-blue-50/70' : 'bg-white'}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="h-3 w-3 rounded-xs shrink-0"
                        style={{ backgroundColor: slice.color }}
                      />
                      <span className="font-semibold text-slate-900 truncate">
                        {slice.label}
                      </span>
                      <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                        ({slice.count} rows)
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                      <span className="font-bold text-slate-900">
                        {formatMetricValue(
                          slice.value,
                          isCurrencyMetric,
                          effectiveAggregation,
                          executiveKpis.currencies
                        )}
                      </span>
                      <span className="w-12 text-right font-semibold text-blue-700">
                        {share}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. ANOMALY DISTRIBUTION */}
        {effectiveChartType === 'anomalies' && (
          <div className="grid grid-cols-1 md:grid-cols-12 items-center gap-6">
            <div className="md:col-span-5 flex flex-col items-center justify-center">
              {anomalyStats.total === 0 ? (
                <div className="py-14 text-center text-xs text-emerald-700 font-semibold">
                  Zero anomalies detected in this dataset.
                </div>
              ) : (
                <div className="relative w-52 h-52">
                  <svg
                    viewBox="0 0 220 220"
                    className="w-full h-full overflow-visible"
                    role="img"
                    aria-label="Anomaly severity breakdown"
                  >
                    {(() => {
                      let angleCursor = 0;
                      return anomalyStats.severities.map((slice, idx) => {
                        const sliceAngle = (slice.value / anomalyStats.total) * 360;
                        const startAngle = angleCursor;
                        const endAngle = angleCursor + sliceAngle;
                        angleCursor = endAngle;
                        const isHovered = hoveredIndex === idx;
                        const path = describeDonutArc(
                          110,
                          110,
                          isHovered ? 100 : 95,
                          65,
                          startAngle,
                          endAngle - (anomalyStats.severities.length > 1 ? 2 : 0)
                        );
                        return (
                          <path
                            key={slice.label}
                            d={path}
                            fill={slice.color}
                            opacity={hoveredIndex !== null && !isHovered ? 0.4 : 1}
                            className="transition-all duration-200 cursor-pointer"
                            onMouseEnter={() => setHoveredIndex(idx)}
                            onMouseLeave={() => setHoveredIndex(null)}
                          />
                        );
                      });
                    })()}
                  </svg>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[11px] font-medium text-slate-500">
                      {hoveredIndex !== null && anomalyStats.severities[hoveredIndex]
                        ? anomalyStats.severities[hoveredIndex].label.split(' ')[0]
                        : 'Total Findings'}
                    </span>
                    <span className="font-mono text-xl font-bold tabular-nums text-slate-900">
                      {hoveredIndex !== null && anomalyStats.severities[hoveredIndex]
                        ? anomalyStats.severities[hoveredIndex].value
                        : anomalyStats.total}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="md:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {anomalyStats.severities.map((sev, idx) => {
                  const pct = ((sev.value / Math.max(1, anomalyStats.total)) * 100).toFixed(0);
                  return (
                    <div
                      key={sev.label}
                      onMouseEnter={() => setHoveredIndex(idx)}
                      onMouseLeave={() => setHoveredIndex(null)}
                      className="rounded-lg border border-slate-200 px-3.5 py-2.5 bg-slate-50/70"
                    >
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
                        <span
                          className="h-2.5 w-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: sev.color }}
                        />
                        <span className="truncate">{sev.label}</span>
                      </div>
                      <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
                        <span className="text-lg font-bold text-slate-900">
                          {sev.value}
                        </span>
                        <span className="text-xs text-slate-500">
                          {pct}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {anomalyStats.categories.length > 0 && (
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
                  {anomalyStats.categories.slice(0, 6).map((cat) => {
                    const barPct = Math.round(
                      (cat.count / Math.max(1, anomalyStats.total)) * 100
                    );
                    const color =
                      cat.severity === 'critical'
                        ? '#E11D48'
                        : cat.severity === 'warning'
                        ? '#D97706'
                        : '#059669';
                    return (
                      <div
                        key={cat.category}
                        className="flex items-center justify-between gap-4 px-3.5 py-2 text-xs"
                      >
                        <span className="font-medium text-slate-800 truncate">
                          {cat.category}
                        </span>
                        <div className="flex items-center gap-3 w-48 shrink-0">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${barPct}%`, backgroundColor: color }}
                            />
                          </div>
                          <span className="w-8 text-right font-mono font-semibold tabular-nums text-slate-900">
                            {cat.count}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 4. TREND / LINE CHART */}
        {effectiveChartType === 'trend' && (
          <div>
            {!activeDateCol || trendData.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
                <Calendar className="h-7 w-7 text-slate-400" />
                <div className="text-sm font-semibold text-slate-900">
                  No chronological date series detected
                </div>
                <p className="text-xs text-slate-600 max-w-md">
                  Trend charts appear automatically when normalized ISO-8601 dates are present in the dataset.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Timeline by{' '}
                    <span className="font-mono font-semibold text-blue-700">
                      {activeDateCol}
                    </span>{' '}
                    ·{' '}
                    <span className="font-semibold text-slate-900">
                      {effectiveAggregation === 'count'
                        ? 'Entries per day'
                        : `${effectiveNumeric} (${effectiveAggregation})`}
                    </span>
                  </span>
                  {hoveredIndex !== null && trendData[hoveredIndex] && (
                    <span className="font-mono font-semibold tabular-nums text-blue-700">
                      {trendData[hoveredIndex].displayDate} ({trendData[hoveredIndex].date}) ·{' '}
                      {formatMetricValue(
                        trendData[hoveredIndex].value,
                        isCurrencyMetric,
                        effectiveAggregation,
                        executiveKpis.currencies
                      )}{' '}
                      ({trendData[hoveredIndex].count} row{trendData[hoveredIndex].count === 1 ? '' : 's'})
                    </span>
                  )}
                </div>

                {(() => {
                  const W = 760;
                  const H = 264;
                  const padL = 72;
                  const padR = 26;
                  const padT = 26;
                  const padB = 52;
                  const plotW = W - padL - padR;
                  const plotH = H - padT - padB;

                  const values = trendData.map((p) => p.value);
                  const rawMin = Math.min(...values);
                  const rawMax = Math.max(...values);
                  const rawRange = Math.max(1, rawMax - rawMin);
                  const hasNegative = rawMin < 0;

                  const minVal = hasNegative
                    ? rawMin - Math.max(rawRange * 0.25, Math.abs(rawMin) * 0.45)
                    : 0;
                  const maxVal =
                    rawMax > 0
                      ? rawMax + rawRange * 0.14
                      : Math.max(1, rawRange * 0.2);
                  const span = maxVal - minVal || 1;

                  const valueToY = (v: number) =>
                    padT + plotH - ((v - minVal) / span) * plotH;

                  const yZero = Math.max(padT, Math.min(padT + plotH, valueToY(0)));

                  const coords = trendData.map((pt, i) => {
                    const x =
                      trendData.length === 1
                        ? padL + plotW / 2
                        : padL + (i / (trendData.length - 1)) * plotW;
                    const y = valueToY(pt.value);
                    return { ...pt, x, y };
                  });

                  const linePath = coords
                    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
                    .join(' ');
                  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${yZero} L ${coords[0].x} ${yZero} Z`;

                  const tickFractions = hasNegative ? [0, 0.33, 0.67, 1] : [0, 0.5, 1];
                  const ticks = tickFractions.map((t) => {
                    const val = minVal + t * span;
                    return { val, y: valueToY(val) };
                  });

                  const minLabelGapPx = 74;
                  const labelIndices = new Set<number>();
                  let lastLabelX = -Infinity;
                  coords.forEach((pt, idx) => {
                    if (idx === 0) {
                      labelIndices.add(0);
                      lastLabelX = pt.x;
                      return;
                    }
                    if (idx === coords.length - 1) {
                      if (pt.x - lastLabelX < minLabelGapPx * 0.65 && labelIndices.size > 1) {
                        const prev = Array.from(labelIndices).pop();
                        if (prev !== undefined && prev !== 0) labelIndices.delete(prev);
                      }
                      labelIndices.add(idx);
                      return;
                    }
                    if (pt.x - lastLabelX >= minLabelGapPx) {
                      labelIndices.add(idx);
                      lastLabelX = pt.x;
                    }
                  });

                  const uniqueYears = new Set(trendData.map((pt) => pt.date.slice(0, 4)));
                  const showYearInAxis = uniqueYears.size > 1;

                  const hoveredPt = hoveredIndex !== null ? coords[hoveredIndex] : null;
                  const tooltipW = 204;
                  const tooltipH = 44;
                  const tooltipX = hoveredPt
                    ? Math.max(
                        padL + 4,
                        Math.min(W - padR - tooltipW - 4, hoveredPt.x - tooltipW / 2)
                      )
                    : 0;
                  const placeTooltipBelow = hoveredPt ? hoveredPt.y < padT + tooltipH + 14 : false;
                  const tooltipY = hoveredPt
                    ? placeTooltipBelow
                      ? Math.min(padT + plotH - tooltipH, hoveredPt.y + 12)
                      : hoveredPt.y - tooltipH - 12
                    : 0;

                  return (
                    <div className="w-full overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${W} ${H}`}
                        className={`w-full min-w-[540px] ${isBoardMode ? 'h-80' : 'h-64'}`}
                        role="img"
                        aria-label="Chronological trend line chart"
                      >
                        <defs>
                          <linearGradient id="docucleanseTrendFill" x1="0" y1="0" x2="0" y2="1">
                            <stop
                              offset="0%"
                              stopColor="#2563EB"
                              stopOpacity={isBoardMode ? '0.24' : '0.18'}
                            />
                            <stop
                              offset="60%"
                              stopColor="#06B6D4"
                              stopOpacity="0.06"
                            />
                            <stop
                              offset="100%"
                              stopColor="#FFFFFF"
                              stopOpacity="0.0"
                            />
                          </linearGradient>
                          <linearGradient id="docucleanseTrendStroke" x1="0" y1="0" x2="1" y2="0">
                            <stop offset="0%" stopColor="#2563EB" />
                            <stop offset="60%" stopColor="#06B6D4" />
                            <stop offset="100%" stopColor="#10B981" />
                          </linearGradient>
                        </defs>

                        {/* Horizontal Gridlines & Y Ticks */}
                        {ticks.map((tk, idx) => (
                          <g key={idx}>
                            <line
                              x1={padL}
                              x2={W - padR}
                              y1={tk.y}
                              y2={tk.y}
                              stroke="#E2E8F0"
                              strokeDasharray="3 3"
                            />
                            <text
                              x={padL - 8}
                              y={tk.y + 4}
                              textAnchor="end"
                              fill="#64748B"
                              className="text-[10px] font-mono"
                            >
                              {formatMetricValue(
                                tk.val,
                                isCurrencyMetric,
                                effectiveAggregation,
                                executiveKpis.currencies
                              )}
                            </text>
                          </g>
                        ))}

                        {/* Distinct $0 Baseline when negative values exist */}
                        {hasNegative && maxVal > 0 && (
                          <g>
                            <line
                              x1={padL}
                              x2={W - padR}
                              y1={yZero}
                              y2={yZero}
                              stroke="#94A3B8"
                              strokeWidth="1"
                            />
                            <text
                              x={W - padR}
                              y={yZero - 4}
                              textAnchor="end"
                              fill="#64748B"
                              className="text-[9px] font-mono"
                            >
                              0.00 baseline
                            </text>
                          </g>
                        )}

                        {/* X-Axis Baseline separated cleanly below plot area */}
                        <line
                          x1={padL}
                          x2={W - padR}
                          y1={padT + plotH + 8}
                          y2={padT + plotH + 8}
                          stroke="#CBD5E1"
                          strokeWidth="1"
                        />

                        {/* Area + Electric Blue to Cyan Trend Line */}
                        {coords.length > 1 && (
                          <path d={areaPath} fill="url(#docucleanseTrendFill)" />
                        )}
                        <path
                          d={linePath}
                          fill="none"
                          stroke="url(#docucleanseTrendStroke)"
                          strokeWidth={isBoardMode ? '3' : '2.5'}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />

                        {/* Interactive Nodes & Non-Overlapping X Labels */}
                        {coords.map((pt, idx) => {
                          const isHovered = hoveredIndex === idx;
                          const isNeg = pt.value < 0;
                          const showLabel = labelIndices.has(idx);
                          const xLabelText = showYearInAxis
                            ? `${pt.shortDate} '${pt.date.slice(2, 4)}`
                            : pt.shortDate;

                          return (
                            <g
                              key={pt.date}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredIndex(idx)}
                              onMouseLeave={() => setHoveredIndex(null)}
                            >
                              {isHovered && (
                                <line
                                  x1={pt.x}
                                  x2={pt.x}
                                  y1={padT}
                                  y2={padT + plotH + 8}
                                  stroke="#94A3B8"
                                  strokeDasharray="2 2"
                                />
                              )}
                              <circle
                                cx={pt.x}
                                cy={pt.y}
                                r={isHovered ? 6.5 : 4.25}
                                fill="#FFFFFF"
                                stroke={isNeg ? '#E11D48' : '#2563EB'}
                                className="transition-all duration-150"
                                strokeWidth={isHovered ? 3 : 2}
                              />
                              <circle cx={pt.x} cy={pt.y} r={16} fill="transparent" />
                              {showLabel && (
                                <text
                                  x={pt.x}
                                  y={H - 14}
                                  textAnchor={
                                    idx === 0
                                      ? 'start'
                                      : idx === coords.length - 1
                                      ? 'end'
                                      : 'middle'
                                  }
                                  fill="#64748B"
                                  className="text-[10px] font-mono"
                                >
                                  {xLabelText}
                                </text>
                              )}
                            </g>
                          );
                        })}

                        {/* Floating SVG Hover Tooltip */}
                        {hoveredPt && (
                          <g className="pointer-events-none">
                            <rect
                              x={tooltipX}
                              y={tooltipY}
                              width={tooltipW}
                              height={tooltipH}
                              rx={6}
                              fill="#0F172A"
                              stroke="#334155"
                              strokeWidth="1"
                            />
                            <text
                              x={tooltipX + 10}
                              y={tooltipY + 17}
                              fill="#CBD5E1"
                              className="text-[10px] font-mono"
                            >
                              {hoveredPt.displayDate} ({hoveredPt.date})
                            </text>
                            <text
                              x={tooltipX + 10}
                              y={tooltipY + 34}
                              fill={hoveredPt.value < 0 ? '#FB7185' : '#38BDF8'}
                              className="text-[11px] font-mono font-semibold"
                            >
                              {formatMetricValue(
                                hoveredPt.value,
                                isCurrencyMetric,
                                effectiveAggregation,
                                executiveKpis.currencies
                              )}{' '}
                              · {hoveredPt.count} {hoveredPt.count === 1 ? 'row' : 'rows'}
                            </text>
                          </g>
                        )}
                      </svg>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  if (isBoardMode) {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-50 text-slate-900 overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-label="Board Presentation Mode"
      >
        <div className="mx-auto w-full max-w-[1600px] px-5 sm:px-10 py-7 space-y-6">
          {/* Executive Light Board Masthead with Royal Violet & Gold Prestige Tag */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 pb-5">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300 shadow-xs">
                  <Presentation className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                  <span>Executive Board Presentation</span>
                </span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-semibold text-slate-700">Rafi Digital Studio</span>
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {executiveKpis.timestampUtc}
                </span>
              </div>
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 truncate">
                {job.fileName}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <span className="hidden lg:inline font-mono text-xs text-slate-500 tabular-nums">
                SHA-256: {executiveKpis.fileHashPreview}
              </span>
              <button
                type="button"
                onClick={() => setIsBoardMode(false)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5 shrink-0" />
                <span>Exit Presentation (Esc)</span>
              </button>
            </div>
          </div>

          {executiveKpiStrip}
          {chartPanel}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-xs text-slate-600 shadow-sm">
            {executiveKpis.hasFinancialColumn ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                {isMultiCurrency && (
                  <>
                    <span className="font-sans text-[11px] font-semibold text-amber-700">
                      Unconverted Face Value ({displayCurrencyCodes.join(' · ')})
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                  </>
                )}
                <span>
                  Input Sum:{' '}
                  <strong className="text-slate-900">
                    {formatExecutiveCurrency(executiveKpis.inputSum, executiveKpis.currencies)}
                  </strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>
                  Reconciled Output:{' '}
                  <strong className="text-slate-900">
                    {formatExecutiveCurrency(executiveKpis.outputSum, executiveKpis.currencies)}
                  </strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>
                  Variance:{' '}
                  <strong className="text-blue-700">
                    {executiveKpis.reconciledVariance >= 0 ? '+' : ''}
                    {formatExecutiveCurrency(
                      executiveKpis.reconciledVariance,
                      executiveKpis.currencies
                    )}
                  </strong>
                </span>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span>
                  Records Verified:{' '}
                  <strong className="text-slate-900">
                    {executiveKpis.rowsCleaned}/{executiveKpis.rowsIngested}
                  </strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span>
                  Unique Entities:{' '}
                  <strong className="text-slate-900">
                    {executiveKpis.uniqueEntitiesCount.toLocaleString('en-US')}
                  </strong>
                </span>
                <span className="text-slate-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-500">
                  Non-Financial Dataset · Categorical Analytics
                </span>
              </div>
            )}
            <span className="text-slate-500">
              Ephemeral RAM Processing · Pre-Audit Ready · Rafi Digital Studio
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="space-y-4">
      {executiveKpiStrip}
      {chartPanel}
    </section>
  );
}
