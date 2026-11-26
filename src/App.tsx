import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Columns2,
  Table2,
  X,
  Zap,
} from 'lucide-react';
import { AnomalyCards } from './components/AnomalyCards';
import { BillingWebhooksView } from './components/BillingWebhooksView';
import { DataComparisonTable } from './components/DataComparisonTable';
import { DataVisualizer } from './components/DataVisualizer';
import { Footer } from './components/Footer';
import { Hero } from './components/Hero';
import { HistoryView } from './components/HistoryView';
import { LegalModal, type LegalDocSection } from './components/LegalModal';
import { PaywallModal } from './components/PaywallModal';
import { SecurityArchitectureModal } from './components/SecurityArchitectureModal';
import { Sidebar, type ActiveTab } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { UploadDropzone } from './components/UploadDropzone';
import {
  createSampleCsvFile,
  createSampleReceiptImageFile,
} from './data/sampleDatasets';
import {
  ApiBusinessError,
  cleanUploadedFile,
  clearAllProTokensFromStorage,
  createDefaultFreeQuota,
  downloadExportFile,
  enforceVerifiedSubscriptionOnQuota,
  fetchJobs,
  fetchQuotaAndLogs,
  hasVerifiedPaddleSubscription,
  setDemoQuotaMode,
} from './services/api';
import type { CleanJob, PaywallContext, QuotaSnapshot, UsageLog } from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('workspace');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [quota, setQuota] = useState<QuotaSnapshot>(() => createDefaultFreeQuota());
  const isPro =
    hasVerifiedPaddleSubscription() && (quota.plan === 'pro' || quota.tokenBalance > 0);
  const [jobs, setJobs] = useState<CleanJob[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLog[]>([]);
  const [activeJob, setActiveJob] = useState<CleanJob | null>(null);
  const [excludedRowIndices, setExcludedRowIndices] = useState<Set<number>>(() => new Set());

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingFileName, setProcessingFileName] = useState<string | null>(null);
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);
  const [showDropzone, setShowDropzone] = useState(true);
  const [workspaceView, setWorkspaceView] = useState<'table' | 'charts' | 'split'>('split');

  useEffect(() => {
    setExcludedRowIndices(new Set());
  }, [activeJob?.id]);

  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [paywall, setPaywall] = useState<PaywallContext>({
    open: false,
    reason: '',
  });

  const [legalModal, setLegalModal] = useState<{
    open: boolean;
    section: LegalDocSection;
  }>({
    open: false,
    section: 'terms',
  });
  const [securityBriefOpen, setSecurityBriefOpen] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light');
    root.classList.add('dark');
    try {
      localStorage.removeItem('docucleanse_theme');
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const fetchAccountState = useCallback(async () => {
    try {
      const [qData, jData] = await Promise.all([fetchQuotaAndLogs(), fetchJobs()]);
      setQuota(enforceVerifiedSubscriptionOnQuota(qData.quota));
      setUsageLogs(qData.usageLogs || []);
      const loadedJobs = jData.jobs || [];
      setJobs(loadedJobs);
    } catch {
      // Keep UI strictly on Free default if initial poll encounters a transient issue
      setQuota((prev) => enforceVerifiedSubscriptionOnQuota(prev));
    }
  }, []);

  useEffect(() => {
    fetchAccountState();
  }, [fetchAccountState]);

  const handleUploadFile = async (file: File) => {
    setBanner(null);

    // Hard client-side guardrail: immediately block >50-row CSV datasets for Free users
    if (!isPro && /\.csv$/i.test(file.name)) {
      const text = await file.text().catch(() => '');
      const nonEmptyLines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0);
      const estimatedDataRows = Math.max(0, nonEmptyLines.length - 1);
      const maxFreeRows = quota.freeRowLimit || 50;
      if (estimatedDataRows > maxFreeRows) {
        setPaywall({
          open: true,
          reason: `Upgrade to Pro ($40/mo) to process ledgers over ${maxFreeRows} rows. "${file.name}" contains ${estimatedDataRows} rows.`,
          code: 'ROW_LIMIT_EXCEEDED',
        });
        return;
      }
    }

    setIsProcessing(true);
    setProcessingFileName(file.name);
    setActiveTab('workspace');

    try {
      const data = await cleanUploadedFile(file);
      const usedDeterministicEngine =
        data.job.auditMetadata?.processingEngine === 'deterministic';
      setActiveJob(data.job);
      setShowDropzone(false);
      setWorkspaceView('split');
      setQuota(enforceVerifiedSubscriptionOnQuota(data.quota));
      setJobs((prev) => [data.job, ...prev.filter((j) => j.id !== data.job.id)]);
      setBanner({
        type: 'success',
        message: usedDeterministicEngine
          ? `Processed via High-Speed Deterministic Engine (Zero Latency) · Verified ${data.job.rowCount}/${data.job.rowCount} rows (${data.job.cellDiffs.length} cells normalized).`
          : `Cleaned "${data.job.fileName}" (${data.job.rowCount} rows, ${data.job.cellDiffs.length} cells normalized).`,
      });
      await fetchAccountState();
    } catch (err) {
      if (err instanceof ApiBusinessError && (err.status === 402 || err.upgradeRequired)) {
        if (err.quota) setQuota(enforceVerifiedSubscriptionOnQuota(err.quota));
        setPaywall({
          open: true,
          reason: err.message,
          code: err.code,
        });
        return;
      }

      const rawMsg = err instanceof Error ? err.message : 'Document processing failed.';
      const isRawUpstreamJsonError =
        rawMsg.includes('"code":503') ||
        rawMsg.includes('"code": 503') ||
        rawMsg.includes('UNAVAILABLE') ||
        rawMsg.includes('503') ||
        rawMsg.includes('429');

      if (!isRawUpstreamJsonError) {
        setBanner({
          type: 'error',
          message: rawMsg,
        });
      }
    } finally {
      setIsProcessing(false);
      setProcessingFileName(null);
    }
  };

  const handleRunSample = async (
    sample: 'expenses' | 'roster' | 'receipt' | 'oversized'
  ) => {
    // Hard Guardrail on Preset Buttons: never process or load the 65-row dataset for Free users
    if (sample === 'oversized' && !isPro) {
      setPaywall({
        open: true,
        reason: 'Upgrade to Pro ($40/mo) to process ledgers over 50 rows.',
        code: 'ROW_LIMIT_EXCEEDED',
      });
      return;
    }

    try {
      const file =
        sample === 'receipt'
          ? await createSampleReceiptImageFile()
          : createSampleCsvFile(sample);
      await handleUploadFile(file);
    } catch (err) {
      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to prepare sample dataset.',
      });
    }
  };

  const handleExport = async (
    jobId: string,
    format: 'csv' | 'xlsx' | 'pdf' | 'certificate'
  ) => {
    setBanner(null);

    // Hard Export Action Guardrail: block XLSX and Pre-Audit PDF for Free users before generating anything
    if ((format === 'xlsx' || format === 'pdf' || format === 'certificate') && !isPro) {
      setPaywall({
        open: true,
        reason:
          format === 'xlsx'
            ? 'Upgrade to Pro ($40/mo) to export multi-tab Executive XLSX workbooks.'
            : 'Upgrade to Pro ($40/mo) to export Pre-Audit Processing Report PDFs.',
        code: 'PRO_EXPORT_LOCKED',
      });
      return;
    }

    const targetJob =
      (activeJob?.id === jobId ? activeJob : jobs.find((j) => j.id === jobId)) || activeJob;
    if (!targetJob) {
      setBanner({ type: 'error', message: 'No active job selected for export.' });
      return;
    }

    const freeExhausted =
      !isPro && quota.freeCleansUsedThisMonth >= quota.freeCleansLimit;

    if (format === 'csv' && freeExhausted) {
      setPaywall({
        open: true,
        reason:
          'You have reached your Free tier monthly limit. Upgrade to Pro ($40/mo) to continue exporting.',
        code: 'EXPORT_LIMIT_REACHED',
      });
      return;
    }

    setExportingFormat(format);
    try {
      const excludedForExport =
        activeJob && targetJob.id === activeJob.id
          ? Array.from(excludedRowIndices).sort((a, b) => a - b)
          : [];
      const { blob, fileName } = await downloadExportFile(targetJob, format, excludedForExport);

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setBanner({
        type: 'success',
        message:
          excludedForExport.length > 0
            ? `Downloaded ${fileName} (${excludedForExport.length} duplicate row${excludedForExport.length > 1 ? 's' : ''} excluded).`
            : `Downloaded ${fileName}.`,
      });
      await fetchAccountState();
    } catch (err) {
      if (err instanceof ApiBusinessError && (err.status === 402 || err.upgradeRequired)) {
        if (err.quota) setQuota(err.quota);
        setPaywall({
          open: true,
          reason: err.message,
          code: err.code,
        });
        return;
      }

      setBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Export failed.',
      });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDemoQuotaMode = async (mode: 'reset_free' | 'exhaust_free') => {
    try {
      clearAllProTokensFromStorage();
      const data = await setDemoQuotaMode(mode);
      const normalized = enforceVerifiedSubscriptionOnQuota(data.quota);
      setQuota(normalized);
      setBanner({
        type: 'success',
        message:
          mode === 'exhaust_free'
            ? 'Simulated 3/3 Free monthly cleans exhausted. Try uploading or exporting to test the Paywall Guardrail.'
            : 'Account reset to Free tier (3 of 3 cleans remaining · Max 50 rows/file). All Pro tokens cleared.',
      });
      await fetchAccountState();
    } catch {
      setBanner({ type: 'error', message: 'Could not update demo quota state.' });
    }
  };

  return (
    <div className="flex h-screen overflow-hidden plum-royal-canvas text-[#FBF7FF]">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        quota={quota}
        isPro={isPro}
        onOpenPaywall={(reason) => setPaywall({ open: true, reason })}
        onDemoQuotaMode={handleDemoQuotaMode}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <TopBar
          activeTab={activeTab}
          activeFileName={activeJob?.fileName}
          quota={quota}
          isPro={isPro}
          isProcessing={isProcessing}
          onNewUpload={() => {
            setActiveJob(null);
            setActiveTab('workspace');
            setShowDropzone(true);
            setBanner(null);
          }}
          onUploadFile={handleUploadFile}
          onOpenPaywall={(reason) => setPaywall({ open: true, reason })}
          onOpenSecurityBrief={() => setSecurityBriefOpen(true)}
          onOpenMobileNav={() => setMobileNavOpen(true)}
        />

        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="mx-auto max-w-[1280px] space-y-6">
            {banner && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs backdrop-blur-sm ${
                  banner.type === 'error'
                    ? 'border-rose-400/35 bg-rose-500/15 text-rose-100'
                    : 'border-emerald-400/30 bg-emerald-500/12 text-emerald-100'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {banner.type === 'error' ? (
                    <AlertCircle className="h-4 w-4 text-rose-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                  )}
                  <span>{banner.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBanner(null)}
                  className="rounded p-1 hover:bg-white/10 cursor-pointer"
                  aria-label="Dismiss notification"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {activeTab === 'workspace' && (
              <div className="space-y-6">
                {!activeJob && !isProcessing && (
                  <Hero
                    isPro={isPro}
                    onLoadSample65={() => handleRunSample('oversized')}
                    onLoadFreeSample={() => handleRunSample('expenses')}
                  />
                )}

                {(!activeJob || showDropzone || isProcessing) && (
                  <UploadDropzone
                    onUploadFile={handleUploadFile}
                    onRunSample={handleRunSample}
                    isProcessing={isProcessing}
                    processingFileName={processingFileName}
                    quota={quota}
                    isPro={isPro}
                    onRequireProUpgrade={(reason, code) =>
                      setPaywall({ open: true, reason, code })
                    }
                    compact={Boolean(activeJob) && !isProcessing}
                    engineStatusBadge={
                      activeJob?.auditMetadata?.processingEngine === 'deterministic'
                        ? activeJob.auditMetadata.processingEngineLabel ||
                          'Processed via High-Speed Deterministic Engine (Zero Latency)'
                        : null
                    }
                  />
                )}

                {activeJob && !isProcessing && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h1 className="text-lg font-bold text-white">
                            {activeJob.fileName}
                          </h1>
                          {activeJob.auditMetadata?.processingEngine === 'deterministic' && (
                            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                              <Zap className="h-3 w-3 shrink-0" />
                              <span>
                                {activeJob.auditMetadata.processingEngineLabel ||
                                  'Processed via High-Speed Deterministic Engine (Zero Latency)'}
                              </span>
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#BFA9D1]">
                          <span className="uppercase font-mono text-[#E6C875]">{activeJob.fileType}</span>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">
                            {activeJob.documentCategory.replace('_', ' ')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(activeJob.createdAt).toLocaleString('en-US')}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div
                          className="flex items-center gap-1 rounded-lg border border-[#4D206B] bg-[#1F0730] p-1"
                          role="group"
                          aria-label="Workspace view mode"
                        >
                          {(
                            [
                              { id: 'table', label: 'Table', icon: Table2 },
                              { id: 'charts', label: 'Charts', icon: BarChart3 },
                              { id: 'split', label: 'Split View', icon: Columns2 },
                            ] as const
                          ).map((mode) => {
                            const Icon = mode.icon;
                            const active = workspaceView === mode.id;
                            return (
                              <button
                                key={mode.id}
                                type="button"
                                onClick={() => setWorkspaceView(mode.id)}
                                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  active
                                    ? 'bg-[#3C1457] text-[#F4DA8C] border border-[#D9B65B]/40 shadow-xs'
                                    : 'text-[#C8B3D8] hover:text-white border border-transparent'
                                }`}
                              >
                                <Icon className="h-3.5 w-3.5 shrink-0" />
                                <span>{mode.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {!showDropzone && (
                          <button
                            type="button"
                            onClick={() => setShowDropzone(true)}
                            className="rounded-lg border border-[#5A297A] bg-[#290B3D] px-3 py-1.5 text-xs font-medium text-[#F5ECFF] hover:bg-[#381252] hover:border-[#D9B65B]/55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Upload Another File
                          </button>
                        )}
                      </div>
                    </div>

                    <AnomalyCards
                      job={activeJob}
                      isPro={isPro}
                      onExport={handleExport}
                      exportingFormat={exportingFormat}
                      excludedRowIndices={excludedRowIndices}
                    />

                    {(workspaceView === 'charts' || workspaceView === 'split') && (
                      <DataVisualizer
                        job={activeJob}
                        excludedRowIndices={excludedRowIndices}
                      />
                    )}

                    {(workspaceView === 'table' || workspaceView === 'split') && (
                      <DataComparisonTable
                        job={activeJob}
                        quota={quota}
                        isPro={isPro}
                        onExport={handleExport}
                        exportingFormat={exportingFormat}
                        excludedRowIndices={excludedRowIndices}
                        onToggleExcludeRow={(rowIdx) =>
                          setExcludedRowIndices((prev) => {
                            const next = new Set(prev);
                            if (next.has(rowIdx)) next.delete(rowIdx);
                            else next.add(rowIdx);
                            return next;
                          })
                        }
                        onSetExcludedRows={(indices) => setExcludedRowIndices(new Set(indices))}
                      />
                    )}
                  </>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <HistoryView
                jobs={jobs}
                usageLogs={usageLogs}
                isPro={isPro}
                onOpenJob={(job) => {
                  setActiveJob(job);
                  setShowDropzone(false);
                  setActiveTab('workspace');
                }}
                onExport={handleExport}
                onGoToUpload={() => {
                  setActiveTab('workspace');
                  setShowDropzone(true);
                }}
              />
            )}

            {activeTab === 'billing' && (
              <BillingWebhooksView
                quota={quota}
                onOpenPaywall={(reason) => setPaywall({ open: true, reason })}
                onQuotaUpdated={(nextQuota, message) => {
                  setQuota(enforceVerifiedSubscriptionOnQuota(nextQuota));
                  setBanner({ type: 'success', message });
                }}
              />
            )}
            <Footer
              onOpenLegal={(section) => setLegalModal({ open: true, section })}
            />
          </div>
        </main>
      </div>

      <PaywallModal
        context={paywall}
        quota={quota}
        onClose={() => setPaywall({ open: false, reason: '' })}
        onUpgradeComplete={(nextQuota, message) => {
          setQuota(enforceVerifiedSubscriptionOnQuota(nextQuota));
          setBanner({ type: 'success', message });
        }}
      />

      <LegalModal
        open={legalModal.open}
        activeSection={legalModal.section}
        onSelectSection={(section) => setLegalModal({ open: true, section })}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
      />

      <SecurityArchitectureModal
        open={securityBriefOpen}
        activeJob={activeJob}
        onClose={() => setSecurityBriefOpen(false)}
      />
    </div>
  );
}
