import { useRef, useState } from 'react';
import {
  Crown,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Lock,
  UploadCloud,
} from 'lucide-react';
import type { QuotaSnapshot } from '../types';

interface UploadDropzoneProps {
  onUploadFile: (file: File) => void;
  onRunSample: (sample: 'expenses' | 'roster' | 'receipt' | 'oversized') => void;
  isProcessing: boolean;
  processingFileName: string | null;
  quota: QuotaSnapshot | null;
  isPro: boolean;
  onRequireProUpgrade: (reason: string, code?: string) => void;
  compact?: boolean;
}

export function UploadDropzone({
  onUploadFile,
  onRunSample,
  isProcessing,
  processingFileName,
  quota,
  isPro,
  onRequireProUpgrade,
  compact = false,
}: UploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onUploadFile(files[0]);
  };

  if (isProcessing) {
    return (
      <div
        className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center justify-center text-center py-6 space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-200 bg-blue-50 text-blue-600">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-semibold text-slate-900">
              Analyzing schema, isolating currencies, and validating checksums...
            </h3>
            <p className="text-sm text-blue-600 font-mono font-medium">
              {processingFileName}
            </p>
          </div>
          <div className="w-full max-w-md space-y-2 pt-2">
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 animate-pulse" />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
              <span>1. Schema &amp; Dates</span>
              <span>2. FX Isolation</span>
              <span>3. SHA-256 Checksum</span>
            </div>
          </div>
          <p className="text-xs text-slate-500">
            Ephemeral RAM processing · Deterministic reconciliation engine
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`relative rounded-2xl border-2 border-dashed transition-all bg-white shadow-sm ${
          dragActive
            ? 'border-blue-500 bg-blue-50/40'
            : 'border-slate-300 hover:border-blue-400'
        } ${compact ? 'p-5' : 'p-10'}`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.xlsx,.xls,.pdf,.png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-600">
            <UploadCloud className="h-5 w-5" />
          </div>

          <div className="space-y-1 max-w-lg">
            <h2 className="text-base font-semibold text-slate-900">
              Drop raw spreadsheets, transaction CSVs, or supplier receipts
            </h2>
            <p className="text-xs text-slate-600">
              Supports CSV, XLSX, XLS, PDF, PNG, JPG (Large files supported — Unlimited rows for Pro)
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5 text-xs">
              {isPro ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                  <Crown className="h-3 w-3 shrink-0" />
                  <span>DocuCleanse Pro (Unlimited Rows Unlocked)</span>
                </span>
              ) : (
                <>
                  <span className="font-semibold text-slate-900">
                    DocuCleanse Free ({quota?.freeRowLimit ?? 50} rows/file)
                  </span>
                  <span className="text-slate-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {Math.max(
                      0,
                      (quota?.freeCleansLimit ?? 3) - (quota?.freeCleansUsedThisMonth ?? 0)
                    )}{' '}
                    of {quota?.freeCleansLimit ?? 3} cleans remaining
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-lg bg-blue-600 hover:bg-blue-700 px-5 py-2 text-xs font-semibold text-white shadow-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select File to Clean
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-xs">
        <span className="text-xs font-medium text-slate-600">
          Try with realistic messy sample data:
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRunSample('expenses')}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-blue-600" />
            <span>Messy Expenses CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onRunSample('roster')}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            <span>Client Roster CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onRunSample('receipt')}
            className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 hover:border-slate-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5 text-indigo-600" />
            <span>Supplier Receipt (PNG)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!isPro) {
                onRequireProUpgrade(
                  'Upgrade to Pro ($29/mo) to process ledgers over 50 rows.',
                  'ROW_LIMIT_EXCEEDED'
                );
                return;
              }
              onRunSample('oversized');
            }}
            className="flex items-center gap-1.5 rounded-md border border-amber-400/40 bg-gradient-to-r from-violet-900 to-indigo-950 hover:from-violet-800 hover:to-indigo-900 px-3 py-1.5 text-xs font-semibold text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title={
              isPro
                ? 'Load 65-row institutional ledger sample'
                : 'Locked on Free tier — Upgrade to Pro ($29/mo) to process ledgers over 50 rows'
            }
          >
            <Lock
              className={`h-3.5 w-3.5 ${
                isPro ? 'text-emerald-400' : 'text-amber-300'
              }`}
            />
            <span>Load Sample 65-Row Ledger</span>
          </button>
        </div>
      </div>
    </div>
  );
}
