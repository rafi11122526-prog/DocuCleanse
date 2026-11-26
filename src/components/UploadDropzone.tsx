import { useRef, useState } from 'react';
import {
  Crown,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Lock,
  UploadCloud,
  Zap,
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
  engineStatusBadge?: string | null;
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
  engineStatusBadge = null,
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
        className="rounded-2xl border border-[#D9B65B]/35 bg-[#220833]/95 p-8 shadow-lg shadow-[#0D0214]/40"
        role="status"
        aria-live="polite"
      >
        <div className="flex flex-col items-center justify-center text-center py-6 space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#D9B65B]/45 bg-[#35104F] text-[#F2DC92]">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-semibold text-white">
              Analyzing schema, isolating currencies, and validating checksums...
            </h3>
            <p className="text-sm text-[#E6C875] font-mono">
              {processingFileName}
            </p>
          </div>
          <div className="w-full max-w-md space-y-2 pt-2">
            <div className="h-2 w-full rounded bg-[#34114C] overflow-hidden">
              <div className="h-full w-2/3 rounded bg-gradient-to-r from-[#C026D3] via-[#E879F9] to-[#E6C875] animate-pulse" />
            </div>
            <div className="flex items-center justify-between text-[11px] font-mono text-[#BFA9D1]">
              <span>1. Schema &amp; Dates</span>
              <span>2. FX Isolation</span>
              <span>3. SHA-256 Checksum</span>
            </div>
          </div>
          <p className="text-xs text-[#9F84B8]">
            Ephemeral RAM processing · Auto-failover to Zero-Latency Deterministic Engine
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
        className={`relative rounded-2xl border border-dashed transition-all ${
          dragActive
            ? 'border-[#E6C875] bg-[#361050]/90 shadow-lg shadow-fuchsia-950/50'
            : 'border-[#65308A] bg-[#220833]/90 hover:border-[#D9B65B]/65'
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
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D9B65B]/45 bg-[#320E4A] text-[#E6C875]">
            <UploadCloud className="h-5 w-5" />
          </div>

          <div className="space-y-1 max-w-lg">
            <h2 className="text-base font-semibold text-white">
              Drop raw spreadsheets, transaction CSVs, or supplier receipts
            </h2>
            <p className="text-xs text-[#C8B3D8]">
              Supports CSV, XLSX, XLS, PDF, PNG, JPG (Large files supported — Unlimited rows for Pro)
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5 text-xs">
              {isPro ? (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#D9B65B]/55 bg-gradient-to-r from-[#3D0F5C] to-[#591683] px-2.5 py-0.5 text-[11px] font-semibold text-[#F4DA8C]">
                  <Crown className="h-3 w-3 shrink-0" />
                  <span>DocuCleanse Pro (Unlimited Rows Unlocked)</span>
                </span>
              ) : (
                <>
                  <span className="font-semibold text-[#F4DA8C]">
                    DocuCleanse Free ({quota?.freeRowLimit ?? 50} rows/file)
                  </span>
                  <span className="text-[#6E3B91]" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-mono tabular-nums text-[#C8B3D8]">
                    {Math.max(
                      0,
                      (quota?.freeCleansLimit ?? 3) - (quota?.freeCleansUsedThisMonth ?? 0)
                    )}{' '}
                    of {quota?.freeCleansLimit ?? 3} cleans remaining
                  </span>
                </>
              )}
            </div>
            {engineStatusBadge && (
              <div className="pt-1.5 flex justify-center">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                  <Zap className="h-3 w-3 shrink-0" />
                  <span>{engineStatusBadge}</span>
                </span>
              </div>
            )}
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-5 py-2 text-xs font-bold text-[#1A0526] shadow-md shadow-[#D9B450]/20 transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              Select File to Clean
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#4E216B] bg-[#220833]/90 px-4 py-3">
        <span className="text-xs font-medium text-[#C8B3D8]">
          Try with realistic messy sample data:
        </span>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onRunSample('expenses')}
            className="flex items-center gap-1.5 rounded-md border border-[#5A297A] bg-[#2B0C40] px-3 py-1.5 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#E6C875]" />
            <span>Messy Expenses CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onRunSample('roster')}
            className="flex items-center gap-1.5 rounded-md border border-[#5A297A] bg-[#2B0C40] px-3 py-1.5 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-400" />
            <span>Client Roster CSV</span>
          </button>

          <button
            type="button"
            onClick={() => onRunSample('receipt')}
            className="flex items-center gap-1.5 rounded-md border border-[#5A297A] bg-[#2B0C40] px-3 py-1.5 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="h-3.5 w-3.5 text-fuchsia-400" />
            <span>Supplier Receipt (PNG)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!isPro) {
                onRequireProUpgrade(
                  'Upgrade to Pro ($40/mo) to process ledgers over 50 rows.',
                  'ROW_LIMIT_EXCEEDED'
                );
                return;
              }
              onRunSample('oversized');
            }}
            className="flex items-center gap-1.5 rounded-md border border-[#D9B65B]/45 bg-[#310E4A] px-3 py-1.5 text-xs font-medium text-[#F4DA8C] hover:bg-[#411461] hover:border-[#E6C875] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title={
              isPro
                ? 'Load 65-row institutional ledger sample'
                : 'Locked on Free tier — Upgrade to Pro ($40/mo) to process ledgers over 50 rows'
            }
          >
            <Lock
              className={`h-3.5 w-3.5 ${
                isPro ? 'text-emerald-400' : 'text-[#E6C875]'
              }`}
            />
            <span>Load Sample 65-Row Ledger</span>
          </button>
        </div>
      </div>
    </div>
  );
}
