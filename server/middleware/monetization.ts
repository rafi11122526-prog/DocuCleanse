import type { NextFunction, Request, Response } from 'express';
import {
  FREE_MAX_ROWS_PER_FILE,
  FREE_MONTHLY_CLEAN_LIMIT,
  getOrCreateUser,
  getUserQuotaSnapshot,
  hasVerifiedLiveBillingGrant,
  resetAccountToFreeForTesting,
} from '../db.ts';
import type { QuotaSnapshot } from '../types.ts';

export const VALID_PADDLE_LIVE_ID_RE = /^(sub|txn)_[a-z0-9]{20,}$/i;

export interface GuardedRequest extends Request {
  docuUserId?: string;
  quotaSnapshot?: QuotaSnapshot;
  isVerifiedPro?: boolean;
}

export function resolveUserId(req: Request): string {
  const headerUser = req.header('x-user-id');
  const queryUser = typeof req.query.userId === 'string' ? req.query.userId : undefined;
  return (headerUser || queryUser || 'usr_demo_freelancer').trim();
}

export function getVerifiedPaddleToken(req: Request): string | null {
  const rawHeader =
    req.header('x-paddle-subscription-token') ||
    req.header('x-paddle-token') ||
    '';
  const trimmed = rawHeader.trim();
  if (!trimmed || /sandbox/i.test(trimmed)) return null;
  return VALID_PADDLE_LIVE_ID_RE.test(trimmed) ? trimmed : null;
}

export function hasVerifiedPaddleToken(req: Request): boolean {
  return getVerifiedPaddleToken(req) !== null;
}

/**
 * Resolves the authoritative quota for the request strictly from SQLite.
 * Pro / Token Pack access is honored ONLY when backed by a server-verified
 * Paddle Live payment (HMAC-verified webhook or Paddle Live API check).
 */
export function resolveAuthoritativeQuota(req: Request): {
  userId: string;
  quota: QuotaSnapshot;
  isVerifiedPro: boolean;
} {
  const userId = resolveUserId(req);
  getOrCreateUser(userId);
  let quota = getUserQuotaSnapshot(userId);

  const hasLiveGrant =
    (quota.plan === 'pro' || quota.tokenBalance > 0) &&
    hasVerifiedLiveBillingGrant(userId);

  if ((quota.plan === 'pro' || quota.tokenBalance > 0) && !hasLiveGrant) {
    // Scrub any legacy unverified sandbox upgrade state
    quota = resetAccountToFreeForTesting(userId);
  }

  const isVerifiedPro = hasLiveGrant && (quota.plan === 'pro' || quota.tokenBalance > 0);
  return { userId, quota, isVerifiedPro };
}

/**
 * Monetization Guardrail Middleware:
 * Checks remaining monthly free cleans and verified Pro subscription status
 * BEFORE triggering the Gemini AI & file-processing pipeline.
 */
export function checkCleanQuota(req: GuardedRequest, res: Response, next: NextFunction): void {
  const { userId, quota, isVerifiedPro } = resolveAuthoritativeQuota(req);

  req.docuUserId = userId;
  req.quotaSnapshot = quota;
  req.isVerifiedPro = isVerifiedPro;

  const canProcess = isVerifiedPro || quota.freeCleansUsedThisMonth < FREE_MONTHLY_CLEAN_LIMIT;
  if (!canProcess) {
    res.status(402).json({
      error: 'MONTHLY_LIMIT_REACHED',
      code: 'MONTHLY_LIMIT_REACHED',
      requiredPlan: 'pro',
      message: `Free tier monthly limit reached (${quota.freeCleansUsedThisMonth}/${FREE_MONTHLY_CLEAN_LIMIT} cleans used in ${quota.billingCycleMonth}). Upgrade to Pro ($40/mo) to continue.`,
      upgradeRequired: true,
      quota,
    });
    return;
  }

  next();
}

/**
 * Secondary Guardrail invoked right after tabular extraction and BEFORE calling Gemini:
 * Strictly rejects any dataset >50 rows with HTTP 402 unless an authenticated,
 * verified Paddle Pro subscription token is present.
 */
export function enforceRowLimit(
  quota: QuotaSnapshot,
  rowCount: number,
  isVerifiedPro = false
): { allowed: true } | { allowed: false; status: number; payload: Record<string, unknown> } {
  const hasVerifiedProAccess =
    isVerifiedPro && (quota.plan === 'pro' || quota.tokenBalance > 0);
  if (!hasVerifiedProAccess && rowCount > FREE_MAX_ROWS_PER_FILE) {
    return {
      allowed: false,
      status: 402,
      payload: {
        error: 'ROW_LIMIT_EXCEEDED',
        code: 'ROW_LIMIT_EXCEEDED',
        requiredPlan: 'pro',
        message: `Upgrade to Pro ($40/mo) to process ledgers over ${FREE_MAX_ROWS_PER_FILE} rows. This file contains ${rowCount} rows.`,
        upgradeRequired: true,
        rowCount,
        quota,
      },
    };
  }
  return { allowed: true };
}

/**
 * Guardrail Middleware for Pro export formats (XLSX workbooks, Pre-Audit PDF & Certificate PDF).
 * Rejects with HTTP 402 unless user has plan === 'pro' AND a verified Paddle subscription token.
 */
export function requireProExport(req: GuardedRequest, res: Response, next: NextFunction): void {
  const { userId, quota, isVerifiedPro } = resolveAuthoritativeQuota(req);
  req.docuUserId = userId;
  req.quotaSnapshot = quota;
  req.isVerifiedPro = isVerifiedPro;

  const paramFormat = typeof req.params.format === 'string' ? req.params.format.toLowerCase() : '';
  const pathLower = req.path.toLowerCase();
  const format =
    paramFormat ||
    (pathLower.endsWith('/xlsx')
      ? 'xlsx'
      : pathLower.endsWith('/pdf')
      ? 'pdf'
      : pathLower.endsWith('/certificate')
      ? 'certificate'
      : 'csv');

  const isProFormat = format === 'xlsx' || format === 'pdf' || format === 'certificate';
  if (isProFormat && !isVerifiedPro) {
    res.status(402).json({
      error: 'PRO_EXPORT_LOCKED',
      code: 'PRO_EXPORT_LOCKED',
      requiredPlan: 'pro',
      message:
        format === 'xlsx'
          ? 'Upgrade to Pro ($40/mo) to export multi-tab Executive XLSX workbooks.'
          : 'Upgrade to Pro ($40/mo) to export Pre-Audit Processing Report PDFs.',
      upgradeRequired: true,
      format,
      quota,
    });
    return;
  }

  next();
}

