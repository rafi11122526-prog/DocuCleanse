import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import {
  consumeCleanCreditAndLog,
  deleteCleanJob,
  getJobById,
  getOrCreateUser,
  getUserJobs,
  getUserUsageLogs,
  logExportAction,
  saveCleanJob,
  updateJobCleanedData,
} from './server/db.ts';
import {
  checkCleanQuota,
  enforceRowLimit,
  requireProExport,
  resolveAuthoritativeQuota,
  resolveUserId,
  type GuardedRequest,
} from './server/middleware/monetization.ts';
import { billingRouter } from './server/routes/billing.ts';
import {
  cleanMultimodalDocument,
  cleanTabularDocument,
} from './server/services/cleaner.ts';
import {
  generateCsvBuffer,
  generateSummaryPdfBuffer,
  generateXlsxBuffer,
} from './server/services/exporter.ts';
import { parseUploadedFile } from './server/services/parser.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 200 * 1024 * 1024, // 200MB max upload
  },
});

async function startServer() {
  const app = express();

  // Paddle and Stripe webhooks require raw request bytes for HMAC SHA-256 signature verification
  app.use('/api/billing/webhook', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use('/api/billing/webhook/paddle', express.raw({ type: 'application/json', limit: '2mb' }));
  app.use('/api/billing/webhook/stripe', express.raw({ type: 'application/json', limit: '2mb' }));

  app.use(express.json({ limit: '200mb' }));
  app.use(express.urlencoded({ limit: '200mb', extended: true }));

  const isAllowedCorsOrigin = (origin: string, reqHost?: string): boolean => {
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1') return true;
      if (host === 'docucleans.com' || host === 'www.docucleans.com') return true;
      if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) return true;
      if (host.endsWith('.run.app') || host.endsWith('.aistudio.google.com')) return true;
      if (process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL') {
        try {
          if (new URL(process.env.APP_URL).origin === parsed.origin) return true;
        } catch {
          // Ignore malformed APP_URL
        }
      }
      return false;
    } catch {
      return false;
    }
  };

  // Scoped CORS middleware for local dev, Vite proxy, and preview containers
  app.use('/api', (req, res, next) => {
    const origin = req.header('origin');
    const reqHost = req.header('x-forwarded-host') || req.header('host');
    if (origin && isAllowedCorsOrigin(origin, reqHost)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, x-user-id, x-paddle-subscription-token, stripe-signature, paddle-signature'
    );
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Health endpoint with ephemeral RAM lifecycle attestation
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'docucleanse-api',
      storageMode: 'ephemeral_ram_memoryStorage',
      rawFileDiskRetention: 'zero',
      timestamp: new Date().toISOString(),
    });
  });

  // Current user quota & usage logs (strictly Free tier unless a verified active Paddle token is supplied)
  app.get('/api/quota', (req, res) => {
    const { userId, quota } = resolveAuthoritativeQuota(req);
    const usageLogs = getUserUsageLogs(userId, 30);
    res.json({ quota, usageLogs });
  });

  // Billing & Webhook routes (Stripe / Lemon Squeezy stubs + sandbox)
  app.use('/api/billing', billingRouter);

  // Core Processing Pipeline guarded by checkCleanQuota middleware
  app.post(
    '/api/clean',
    checkCleanQuota,
    upload.single('file'),
    async (req: GuardedRequest, res) => {
      const uploadedFile = req.file as (Express.Multer.File & { path?: string }) | undefined;
      try {
        const userId = req.docuUserId!;
        const quota = req.quotaSnapshot!;
        const file = uploadedFile;

        if (!file) {
          res.status(400).json({ error: 'No file provided. Upload a CSV, XLSX, PDF, or receipt image.' });
          return;
        }

        const fileHashSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
        const parsed = parseUploadedFile(file.buffer, file.originalname, file.mimetype);

        let job;
        if (parsed.kind === 'tabular') {
          // Enforce 50-row Free tier limit BEFORE calling Gemini AI
          const rowCheck = enforceRowLimit(quota, parsed.rows.length, Boolean(req.isVerifiedPro));
          if (!rowCheck.allowed) {
            res.status(rowCheck.status).json(rowCheck.payload);
            return;
          }

          job = await cleanTabularDocument({
            userId,
            fileName: file.originalname,
            parsed,
            fileHashSha256,
          });
        } else {
          job = await cleanMultimodalDocument({
            userId,
            fileName: file.originalname,
            parsed,
            fileHashSha256,
          });
          const rowCheck = enforceRowLimit(quota, job.rowCount, Boolean(req.isVerifiedPro));
          if (!rowCheck.allowed) {
            res.status(rowCheck.status).json(rowCheck.payload);
            return;
          }
        }

        saveCleanJob(job);
        const billing = consumeCleanCreditAndLog({
          userId,
          jobId: job.id,
          fileName: job.fileName,
          fileType: job.fileType,
          rowCount: job.rowCount,
          anomaliesFound: job.anomalies.length,
          cellsNormalized: job.cellDiffs.length,
        });

        res.json({
          job,
          billingSource: billing.billingSource,
          quota: billing.quota,
        });
      } catch (err) {
        const rawMessage = err instanceof Error ? err.message : 'Failed to process document.';
        const isValidationError =
          rawMessage.includes('empty') ||
          rawMessage.includes('Unsupported') ||
          rawMessage.includes('header row') ||
          rawMessage.includes('worksheets');
        const safeMessage = isValidationError
          ? rawMessage
          : 'Unable to process this file right now. Please verify the file format and try again.';
        res.status(isValidationError ? 400 : 500).json({ error: safeMessage });
      } finally {
        // Ephemeral RAM Lifecycle Guard: deterministically zeroize raw file bytes from memory
        // and defensively unlink any temp path if a stream fallback were ever configured.
        if (uploadedFile?.buffer && Buffer.isBuffer(uploadedFile.buffer)) {
          uploadedFile.buffer.fill(0);
        }
        if (uploadedFile?.path && fs.existsSync(uploadedFile.path)) {
          try {
            fs.unlinkSync(uploadedFile.path);
          } catch {
            // Ignore already-removed temp paths
          }
        }
        if (req.file) {
          req.file.buffer = Buffer.alloc(0);
        }
      }
    }
  );

  // Job history & single job retrieval
  app.get('/api/jobs', (req, res) => {
    const userId = resolveUserId(req);
    getOrCreateUser(userId);
    const jobs = getUserJobs(userId, 25);
    res.json({ jobs });
  });

  const parseFinancialNumeric = (raw: string | undefined): number | null => {
    if (!raw) return null;
    const t = String(raw).trim();
    if (!t || t.startsWith('=') || t.startsWith('[ERROR') || t === '[MISSING]' || t.endsWith('%')) {
      return null;
    }
    const neg = /^\(.*\)$/.test(t);
    let cleaned = t
      .replace(/([-(\s\u00A0]|^)(?:CA|AU|US|NZ|HK|SG|C|A|S)\$/gi, '$1')
      .replace(/\b(USD|EUR|GBP|CAD|AUD|JPY|CHF|NZD|SGD|HKD|PKR|INR|AED|SAR|RS\.?)\b/gi, '')
      .replace(/[$€£¥₹₩₽\s\u00A0()]/g, '');
    if (/^-?\d{1,3}(\.\d{3})*,\d{1,2}$/.test(cleaned) || /^-?\d+,\d{1,2}$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
    if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? (neg ? -Math.abs(parsed) : parsed) : null;
  };

  app.get('/api/jobs/:jobId', (req, res) => {
    const userId = resolveUserId(req);
    const job = getJobById(String(req.params.jobId));
    if (!job || job.userId !== userId) {
      res.status(404).json({ error: 'Clean job not found.' });
      return;
    }
    res.json({ job });
  });

  // Inline Manual Override endpoint — persists verified cell corrections & recalculates audit totals
  app.patch('/api/jobs/:jobId/cell', (req, res) => {
    const userId = resolveUserId(req);
    const job = getJobById(String(req.params.jobId));
    if (!job || job.userId !== userId) {
      res.status(404).json({ error: 'Clean job not found.' });
      return;
    }

    const body = req.body as { rowIndex?: unknown; column?: unknown; value?: unknown } | undefined;
    const rowIndex = Number(body?.rowIndex);
    const column = typeof body?.column === 'string' ? body.column.trim() : '';
    const nextValue = typeof body?.value === 'string' ? body.value : String(body?.value ?? '');

    if (
      !Number.isInteger(rowIndex) ||
      rowIndex < 0 ||
      rowIndex >= job.cleanedRows.length ||
      !column ||
      !job.cleanedHeaders.includes(column) ||
      column === 'raw_amount'
    ) {
      res.status(400).json({ error: 'Invalid rowIndex or editable column specified.' });
      return;
    }

    const updatedRows = job.cleanedRows.map((r, idx) => (idx === rowIndex ? { ...r } : r));
    const targetRow = updatedRows[rowIndex];
    const trimmedVal = nextValue.trim();
    targetRow[column] = trimmedVal;

    // Keep normalized_amount and primary amount column synchronized on manual edit
    const primaryAmtCol =
      job.schemaMappings.find(
        (m) =>
          m.normalizedHeader !== 'raw_amount' &&
          m.normalizedHeader !== 'normalized_amount' &&
          (m.detectedType === 'currency' ||
            /\b(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|mrr|balance)\b/i.test(
              m.normalizedHeader
            )) &&
          !/unit[\s_-]?price|tax|rate/i.test(m.normalizedHeader)
      )?.normalizedHeader || null;

    if (column === 'normalized_amount' && primaryAmtCol && primaryAmtCol in targetRow) {
      targetRow[primaryAmtCol] = trimmedVal;
    } else if (primaryAmtCol && column === primaryAmtCol && 'normalized_amount' in targetRow) {
      targetRow.normalized_amount = trimmedVal;
    }

    const mapping = job.schemaMappings.find((m) => m.normalizedHeader === column);
    const rawHeader = mapping?.rawHeader || column;
    const rawValue = String(job.rawRows[rowIndex]?.[rawHeader] ?? '');

    const updatedDiffs = job.cellDiffs.filter(
      (d) => !(d.rowIndex === rowIndex && d.column === column)
    );
    if (trimmedVal !== rawValue) {
      updatedDiffs.push({
        rowIndex,
        column,
        rawHeader,
        rawValue,
        cleanedValue: trimmedVal,
        changeType: 'manual_override',
      });
    }

    // Recalculate outputSum, reconciledVariance & confidence score cleanly
    let updatedMeta = job.auditMetadata ? { ...job.auditMetadata } : undefined;
    if (updatedMeta) {
      const sumCol =
        (updatedMeta.primaryAmountColumn && job.cleanedHeaders.includes(updatedMeta.primaryAmountColumn)
          ? updatedMeta.primaryAmountColumn
          : null) ||
        (job.cleanedHeaders.includes('normalized_amount') ? 'normalized_amount' : primaryAmtCol);
      if (sumCol) {
        let outSum = 0;
        for (const r of updatedRows) {
          const parsed = parseFinancialNumeric(r[sumCol]);
          if (parsed !== null) outSum += parsed;
        }
        updatedMeta.outputSum = Number(outSum.toFixed(2));
        updatedMeta.reconciledVariance = Number(
          (updatedMeta.outputSum - updatedMeta.inputSum).toFixed(2)
        );
      }
      const activeCols = job.cleanedHeaders.filter((h) => h !== 'raw_amount');
      const totalCells = Math.max(1, updatedRows.length * Math.max(1, activeCols.length));
      const unresolved = updatedRows.reduce(
        (acc, r) =>
          acc + activeCols.filter((h) => /^\[ERROR:/i.test(String(r[h] ?? '').trim())).length,
        0
      );
      updatedMeta.reconciliationConfidenceScore =
        unresolved === 0
          ? 100.0
          : Number(Math.max(0, Math.min(100, ((totalCells - unresolved) / totalCells) * 100)).toFixed(1));
    }

    const saved = updateJobCleanedData({
      jobId: job.id,
      userId,
      cleanedRows: updatedRows,
      cellDiffs: updatedDiffs,
      auditMetadata: updatedMeta,
    });

    if (!saved) {
      res.status(404).json({ error: 'Clean job not found.' });
      return;
    }

    res.json({ job: saved });
  });

  // Delete historical clean job (GDPR Right to Erasure, ownership verified)
  app.delete('/api/jobs/:jobId', (req, res) => {
    const userId = resolveUserId(req);
    const deleted = deleteCleanJob(String(req.params.jobId), userId);
    if (!deleted) {
      res.status(404).json({ error: 'Clean job not found.' });
      return;
    }
    res.json({ ok: true, jobId: String(req.params.jobId) });
  });

  // Helper: honor user-selected excluded duplicate rows (?excludeRows=3,7 or body.excludeRows)
  const applyExcludedRowsForExport = (
    job: NonNullable<ReturnType<typeof getJobById>>,
    rawExclude: unknown
  ) => {
    const excludedSet = new Set<number>();
    if (Array.isArray(rawExclude)) {
      for (const item of rawExclude) {
        const n = Number(item);
        if (Number.isInteger(n) && n >= 0) excludedSet.add(n);
      }
    } else if (typeof rawExclude === 'string' && rawExclude.trim().length > 0) {
      for (const token of rawExclude.split(',')) {
        const n = Number(token.trim());
        if (Number.isInteger(n) && n >= 0) excludedSet.add(n);
      }
    }
    if (excludedSet.size === 0) return job;

    const indexMap = new Map<number, number>();
    const filteredCleanedRows: typeof job.cleanedRows = [];
    const filteredRawRows: typeof job.rawRows = [];
    for (let idx = 0; idx < job.cleanedRows.length; idx++) {
      if (excludedSet.has(idx)) continue;
      indexMap.set(idx, filteredCleanedRows.length);
      filteredCleanedRows.push(job.cleanedRows[idx]);
      filteredRawRows.push(job.rawRows[idx] ?? {});
    }

    // Remap cellDiffs rowIndex so XLSX highlights stay 100% aligned with surviving rows
    const remappedDiffs = job.cellDiffs
      .filter((d) => indexMap.has(d.rowIndex))
      .map((d) => ({ ...d, rowIndex: indexMap.get(d.rowIndex)! }));

    let adjustedOutputSum = job.auditMetadata?.outputSum ?? 0;
    let adjustedVariance = job.auditMetadata?.reconciledVariance ?? 0;
    const primaryCol =
      job.auditMetadata?.primaryAmountColumn ||
      job.cleanedHeaders.find((h) => h === 'normalized_amount') ||
      job.cleanedHeaders.find(
        (h) =>
          /(total[\s_-]?amount|line[\s_-]?total|total|amount|revenue|mrr|balance)/i.test(h) &&
          !/raw_amount|unit[\s_-]?price|tax|rate/i.test(h)
      ) ||
      null;

    if (primaryCol && job.auditMetadata) {
      let sum = 0;
      for (const row of filteredCleanedRows) {
        const parsed = parseFinancialNumeric(row[primaryCol]);
        if (parsed !== null) sum += parsed;
      }
      adjustedOutputSum = Number(sum.toFixed(2));
      adjustedVariance = Number((adjustedOutputSum - job.auditMetadata.inputSum).toFixed(2));
    }

    const excludedNote = ` (${excludedSet.size} duplicate row${excludedSet.size > 1 ? 's' : ''} excluded prior to export.)`;

    return {
      ...job,
      rawRows: filteredRawRows,
      cleanedRows: filteredCleanedRows,
      cellDiffs: remappedDiffs,
      rowCount: filteredCleanedRows.length,
      executiveSummary: job.executiveSummary.includes('excluded prior to export')
        ? job.executiveSummary
        : `${job.executiveSummary}${excludedNote}`,
      auditMetadata: job.auditMetadata
        ? {
            ...job.auditMetadata,
            rowsCleaned: filteredCleanedRows.length,
            outputSum: adjustedOutputSum,
            reconciledVariance: adjustedVariance,
          }
        : undefined,
    };
  };

  // Direct POST Pro export endpoints strictly guarded by requireProExport (HTTP 402 for Free users)
  app.post('/api/export/xlsx', requireProExport, async (req: GuardedRequest, res) => {
    try {
      const body = req.body as { jobId?: string; excludeRows?: unknown } | undefined;
      const jobId = String(body?.jobId || '').trim();
      const rawJob = jobId ? getJobById(jobId) : null;
      if (!rawJob || rawJob.userId !== req.docuUserId) {
        res.status(404).json({ error: 'Clean job not found.' });
        return;
      }
      const job = applyExcludedRowsForExport(rawJob, body?.excludeRows ?? req.query.excludeRows);
      const baseName = path
        .basename(job.fileName, path.extname(job.fileName))
        .replace(/[^a-zA-Z0-9_-]/g, '_');
      const buffer = await generateXlsxBuffer(job);
      logExportAction({
        userId: req.docuUserId!,
        jobId: job.id,
        fileName: job.fileName,
        fileType: job.fileType,
        rowCount: job.rowCount,
        action: 'export_xlsx',
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}_cleaned.xlsx"`);
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'XLSX export failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/export/pdf', requireProExport, async (req: GuardedRequest, res) => {
    try {
      const body = req.body as { jobId?: string; excludeRows?: unknown } | undefined;
      const jobId = String(body?.jobId || '').trim();
      const rawJob = jobId ? getJobById(jobId) : null;
      if (!rawJob || rawJob.userId !== req.docuUserId) {
        res.status(404).json({ error: 'Clean job not found.' });
        return;
      }
      const job = applyExcludedRowsForExport(rawJob, body?.excludeRows ?? req.query.excludeRows);
      const baseName = path
        .basename(job.fileName, path.extname(job.fileName))
        .replace(/[^a-zA-Z0-9_-]/g, '_');
      const buffer = await generateSummaryPdfBuffer(job);
      logExportAction({
        userId: req.docuUserId!,
        jobId: job.id,
        fileName: job.fileName,
        fileType: job.fileType,
        rowCount: job.rowCount,
        action: 'export_pdf',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${baseName}_pre_audit_processing_report.pdf"`
      );
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'PDF export failed.';
      res.status(500).json({ error: message });
    }
  });

  // Pre-Audit Processing Report PDF (strictly Pro — guarded by requireProExport)
  app.get('/api/export/:jobId/certificate', requireProExport, async (req: GuardedRequest, res) => {
    try {
      const userId = req.docuUserId!;
      const rawJob = getJobById(String(req.params.jobId));
      if (!rawJob || rawJob.userId !== userId) {
        res.status(404).json({ error: 'Clean job not found.' });
        return;
      }
      const job = applyExcludedRowsForExport(rawJob, req.query.excludeRows);

      const baseName = path
        .basename(job.fileName, path.extname(job.fileName))
        .replace(/[^a-zA-Z0-9_-]/g, '_');

      if (job.auditMetadata) {
        res.setHeader('X-DocuCleanse-SHA256', job.auditMetadata.fileHashSha256);
        res.setHeader('X-DocuCleanse-Timestamp-UTC', job.auditMetadata.timestampUtc);
        res.setHeader(
          'X-DocuCleanse-Row-Checksum',
          `${job.auditMetadata.rowsIngested}/${job.auditMetadata.rowsCleaned}:${job.auditMetadata.rowChecksumMatch ? 'VERIFIED' : 'MISMATCH'}`
        );
      }

      const buffer = await generateSummaryPdfBuffer(job);
      logExportAction({
        userId,
        jobId: job.id,
        fileName: job.fileName,
        fileType: job.fileType,
        rowCount: job.rowCount,
        action: 'export_pdf',
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${baseName}_pre_audit_processing_report.pdf"`
      );
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Pre-Audit Processing Report export failed.';
      res.status(500).json({ error: message });
    }
  });

  // Export endpoint guarded by requireProExport for XLSX & PDF formats
  app.get('/api/export/:jobId/:format', requireProExport, async (req: GuardedRequest, res) => {
    try {
      const jobId = String(req.params.jobId);
      const format = String(req.params.format).toLowerCase();
      const rawJob = getJobById(jobId);

      if (!rawJob || rawJob.userId !== req.docuUserId) {
        res.status(404).json({ error: 'Clean job not found.' });
        return;
      }
      const job = applyExcludedRowsForExport(rawJob, req.query.excludeRows);

      const baseName = path.basename(job.fileName, path.extname(job.fileName)).replace(/[^a-zA-Z0-9_-]/g, '_');

      // Attach Institutional Audit Trail & Compliance HTTP Headers to every export
      if (job.auditMetadata) {
        res.setHeader('X-DocuCleanse-SHA256', job.auditMetadata.fileHashSha256);
        res.setHeader('X-DocuCleanse-Timestamp-UTC', job.auditMetadata.timestampUtc);
        res.setHeader(
          'X-DocuCleanse-Row-Checksum',
          `${job.auditMetadata.rowsIngested}/${job.auditMetadata.rowsCleaned}:${job.auditMetadata.rowChecksumMatch ? 'VERIFIED' : 'MISMATCH'}`
        );
        res.setHeader(
          'X-DocuCleanse-Reconciled-Variance',
          `input=${job.auditMetadata.inputSum.toFixed(2)};output=${job.auditMetadata.outputSum.toFixed(2)};delta=${job.auditMetadata.reconciledVariance.toFixed(2)}`
        );
      }

      if (format === 'csv') {
        const buffer = generateCsvBuffer(job);
        logExportAction({
          userId: req.docuUserId!,
          jobId: job.id,
          fileName: job.fileName,
          fileType: job.fileType,
          rowCount: job.rowCount,
          action: 'export_csv',
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}_cleaned.csv"`);
        res.send(buffer);
        return;
      }

      if (format === 'xlsx') {
        const buffer = await generateXlsxBuffer(job);
        logExportAction({
          userId: req.docuUserId!,
          jobId: job.id,
          fileName: job.fileName,
          fileType: job.fileType,
          rowCount: job.rowCount,
          action: 'export_xlsx',
        });
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}_cleaned.xlsx"`);
        res.send(buffer);
        return;
      }

      if (format === 'pdf') {
        const buffer = await generateSummaryPdfBuffer(job);
        logExportAction({
          userId: req.docuUserId!,
          jobId: job.id,
          fileName: job.fileName,
          fileType: job.fileType,
          rowCount: job.rowCount,
          action: 'export_pdf',
        });
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${baseName}_pre_audit_processing_report.pdf"`);
        res.send(buffer);
        return;
      }

      res.status(400).json({ error: 'Unsupported export format. Use csv, xlsx, or pdf.' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Export failed.';
      res.status(500).json({ error: message });
    }
  });

  // Ensure unmatched /api/* routes always return JSON instead of SPA HTML
  app.all('/api/*', (req, res) => {
    res.status(404).json({
      error: `API route not found: ${req.method} ${req.originalUrl}`,
    });
  });

  // JSON error handler for /api/* (including Multer upload errors)
  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      const status =
        err instanceof multer.MulterError
          ? 400
          : message.includes('GEMINI_API_KEY')
          ? 503
          : 500;
      res.status(status).json({ error: message });
    }
  );

  // Vite dev middleware vs static production dist
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DocuCleanse server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DocuCleanse server:', err);
  process.exit(1);
});
