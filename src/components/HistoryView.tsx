import { useMemo, useState } from 'react';
import { ArrowUpRight, Download, FileSpreadsheet, FileText, Lock, Search } from 'lucide-react';
import type { CleanJob, UsageLog } from '../types';

interface HistoryViewProps {
  jobs: CleanJob[];
  usageLogs: UsageLog[];
  isPro?: boolean;
  onOpenJob: (job: CleanJob) => void;
  onExport: (jobId: string, format: 'csv' | 'xlsx' | 'pdf') => void;
  onGoToUpload: () => void;
}

export function HistoryView({
  jobs,
  usageLogs,
  isPro = false,
  onOpenJob,
  onExport,
  onGoToUpload,
}: HistoryViewProps) {
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'jobs' | 'logs'>('jobs');

  const filteredJobs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (j) =>
        j.fileName.toLowerCase().includes(q) ||
        j.documentCategory.toLowerCase().includes(q)
    );
  }, [jobs, search]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return usageLogs;
    return usageLogs.filter(
      (l) =>
        l.fileName.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q) ||
        l.billingSource.toLowerCase().includes(q)
    );
  }, [usageLogs, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">
            Audit History &amp; Usage Ledger
          </h1>
          <p className="mt-1 text-xs text-[#C8B3D8]">
            Every processed file, cell normalization count, and export action persisted in SQLite.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9B80B3]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files or actions..."
              className="h-9 w-52 rounded-lg border border-[#562576] bg-[#1F0730] pl-8 pr-3 text-xs text-white placeholder:text-[#9B80B3] focus:border-[#E6C875] focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 rounded-lg border border-[#461B63] bg-[#1A0529] p-1">
            <button
              type="button"
              onClick={() => setView('jobs')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'jobs'
                  ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                  : 'text-[#C8B3D8] hover:text-white border border-transparent'
              }`}
            >
              Cleaned Files ({jobs.length})
            </button>
            <button
              type="button"
              onClick={() => setView('logs')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                view === 'logs'
                  ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                  : 'text-[#C8B3D8] hover:text-white border border-transparent'
              }`}
            >
              Usage Logs ({usageLogs.length})
            </button>
          </div>
        </div>
      </div>

      {view === 'jobs' ? (
        filteredJobs.length === 0 ? (
          <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 px-6 py-14 text-center space-y-3 shadow-sm">
            <FileSpreadsheet className="mx-auto h-8 w-8 text-[#E6C875]" />
            <div className="text-sm font-semibold text-white">
              No processed documents yet
            </div>
            <p className="text-xs text-[#C8B3D8] max-w-md mx-auto">
              Upload a raw transaction CSV, Excel ledger, or supplier receipt to inspect side-by-side cleaning and anomaly audits.
            </p>
            <button
              type="button"
              onClick={onGoToUpload}
              className="mt-2 rounded-lg bg-gradient-to-r from-[#F2DC92] via-[#DBB754] to-[#BD8E2A] hover:from-[#F8E6A6] hover:via-[#E5C261] hover:to-[#CA9A34] px-4 py-2 text-xs font-bold text-[#1A0526] transition-all cursor-pointer"
            >
              Go to Data Cleaner
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-x-auto shadow-sm">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#461B63] bg-[#1A0529] text-[11px] font-semibold text-[#BFA9D1]">
                  <th className="py-3 px-4">File Name</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">Rows</th>
                  <th className="py-3 px-4 text-right">Cells Fixed</th>
                  <th className="py-3 px-4 text-right">Anomalies</th>
                  <th className="py-3 px-4">Processed</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3D1557] text-xs">
                {filteredJobs.map((job) => (
                  <tr key={job.id} className="hover:bg-[#2E0D44]/70">
                    <td className="py-3 px-4 font-mono font-medium text-white">
                      {job.fileName}
                    </td>
                    <td className="py-3 px-4 capitalize text-[#C8B3D8]">
                      {job.documentCategory.replace('_', ' ')}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#E8DAF5]">
                      {job.rowCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-400">
                      {job.cellDiffs.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#F5C451]">
                      {job.anomalies.length}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#BFA9D1] whitespace-nowrap">
                      {new Date(job.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenJob(job)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <span>Inspect</span>
                          <ArrowUpRight className="h-3 w-3 text-[#E6C875]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onExport(job.id, 'csv')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Download className="h-3 w-3 text-[#E6C875]" />
                          <span>CSV</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onExport(job.id, 'xlsx')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 whitespace-nowrap shrink-0 cursor-pointer"
                          title={isPro ? 'Export XLSX workbook' : 'Upgrade to Pro ($40/mo) to export XLSX'}
                        >
                          {isPro ? (
                            <FileSpreadsheet className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Lock className="h-3 w-3 text-[#F5C451]" />
                          )}
                          <span>XLSX</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onExport(job.id, 'pdf')}
                          className="inline-flex items-center gap-1 rounded-md border border-[#5A297A] bg-[#2B0C40] px-2.5 py-1 text-xs font-medium text-[#F5ECFF] hover:bg-[#3A1356] hover:border-[#D9B65B]/55 whitespace-nowrap shrink-0 cursor-pointer"
                          title={isPro ? 'Export Pre-Audit PDF' : 'Upgrade to Pro ($40/mo) to export Pre-Audit PDF'}
                        >
                          {isPro ? (
                            <FileText className="h-3 w-3 text-[#E6C875]" />
                          ) : (
                            <Lock className="h-3 w-3 text-[#F5C451]" />
                          )}
                          <span>PDF</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <div className="rounded-xl border border-[#4E216B] bg-[#220833]/95 overflow-x-auto shadow-sm">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#461B63] bg-[#1A0529] text-[11px] font-semibold text-[#BFA9D1]">
                <th className="py-3 px-4">Timestamp</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">File</th>
                <th className="py-3 px-4 text-right">Rows</th>
                <th className="py-3 px-4">Billing Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#3D1557] text-xs">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#BFA9D1]">
                    No usage events recorded yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#2E0D44]/70">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#BFA9D1] whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-medium text-[#F4DA8C]">
                      {log.action}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-white">
                      {log.fileName}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#E8DAF5]">
                      {log.rowCount}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[#C8B3D8]">
                      {log.billingSource}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
