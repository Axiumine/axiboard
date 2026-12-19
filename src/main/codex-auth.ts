// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Codex account usage.
//
// Mirrors claude-auth.js: read the CLI's stored OAuth token, ask its account
// endpoint how much quota is left, and hand back rows in the shape the status
// bar gauge and stats view already render.
//
// Endpoint and headers were read out of the codex binary. `/backend-api/wham/usage`
// is the one that answers; the `/api/codex/usage` alias in its strings is
// internal and returns 403 from outside.

import fs from 'fs';
import os from 'os';
import path from 'path';

/** The tokens the codex CLI stores after login. */
export interface CodexOAuth {
  accessToken: string;
  accountId: string | null;
}

interface CodexWindow {
  used_percent?: number | null;
  limit_window_seconds?: number | null;
  reset_at?: string | number | null;
  reset_after_seconds?: number | null;
}

interface CodexRateLimit {
  primary_window?: CodexWindow | null;
  secondary_window?: CodexWindow | null;
  limit_reached?: boolean | null;
}

/** The body of codex's usage endpoint, as far as this module reads it. */
interface CodexUsageResponse {
  rate_limit?: CodexRateLimit | null;
  additional_rate_limits?: Array<{
    limit_name?: string | null;
    metered_feature?: string | null;
    rate_limit?: CodexRateLimit | null;
  }> | null;
  plan_type?: string | null;
  credits?: {
    balance?: unknown;
    unlimited?: unknown;
    has_credits?: unknown;
  } | null;
  rate_limit_reset_credits?: { available_count?: number | null } | null;
}

/** One gauge row. */
export interface CodexGaugeRow {
  kind: 'codex';
  runtime: 'codex';
  short: string;
  label: string;
  model: string | null;
  percent: number;
  reset: string | null;
  severity: 'high' | 'normal';
}

export interface CodexUsage {
  runtime?: 'codex';
  limits?: CodexGaugeRow[];
  planType?: string;
  credits?: { balance: unknown; unlimited: boolean; hasCredits: boolean };
  resetCredits?: number;
  limitReached?: boolean;
}

interface RateLimited {
  _rateLimited: true;
  retryAfterSeconds: number;
}

export const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';

export function codexHome(): string {
  return process.env.CODEX_HOME
    ? path.resolve(process.env.CODEX_HOME)
    : path.join(os.homedir(), '.codex');
}

/** OAuth tokens the codex CLI stores after login. Null if not signed in. */
export function getOAuthToken(): CodexOAuth | null {
  try {
    const raw = fs.readFileSync(path.join(codexHome(), 'auth.json'), 'utf8');
    const parsed = JSON.parse(raw);
    const accessToken = parsed?.tokens?.access_token;
    if (!accessToken) return null;
    return { accessToken, accountId: parsed.tokens.account_id || null };
  } catch {
    return null;
  }
}

/**
 * How the codex CLI is logged in: a ChatGPT plan (its quota can be read), an API key (billed per token, nothing to read), or
 * not at all. It tells the mode and nothing else: the key itself is never kept or shown.
 */
export function getAuthMode(): 'chatgpt' | 'apikey' | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(codexHome(), 'auth.json'), 'utf8')) as {
      auth_mode?: unknown;
      tokens?: { access_token?: unknown };
      OPENAI_API_KEY?: unknown;
    } | null;
    if (parsed?.auth_mode === 'apikey') return 'apikey';
    if (parsed?.tokens?.access_token) return 'chatgpt';
    return typeof parsed?.OPENAI_API_KEY === 'string' && parsed.OPENAI_API_KEY !== '' ? 'apikey' : null;
  } catch {
    return null;
  }
}

/** A date string, or a time in milliseconds, or in seconds. */
function dateOf(value: string | number): Date {
  return typeof value === 'string' || value > 1e12 ? new Date(value) : new Date(value * 1000);
}

/** The time of day as "7am" or "7:05pm". */
function clockTime(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const ampm = hours >= 12 ? 'pm' : 'am';
  const h = hours % 12 || 12;
  return minutes === 0 ? `${h}${ampm}` : `${h}:${String(minutes).padStart(2, '0')}${ampm}`;
}

// The same wording for both CLIs' resets (claude-auth.ts reads it from here): "7am (CEST)", "tomorrow at 7am (CEST)", "Dec 20 at 7am (CEST)".
export function formatResetTime(value: string | number | null | undefined): string | null {
  if (!value) return null;
  const resetDate = dateOf(value);
  if (isNaN(resetDate.getTime())) return null;
  const now = new Date();
  const timeStr = clockTime(resetDate);

  const tz = Intl.DateTimeFormat('en', { timeZoneName: 'short' }).formatToParts(resetDate)
    .find(p => p.type === 'timeZoneName')?.value || '';

  // Which calendar day it lands on, not how far away it is: a reset 8 hours
  // from 11pm is tomorrow, and a bare "7am" would read as one that has passed.
  // Rounded, so a DST day of 23 or 25 hours still counts as one day.
  const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const days = Math.round((startOfDay(resetDate) - startOfDay(now)) / 86400000);
  if (days === 0) return `${timeStr} (${tz})`;
  if (days === 1) return `tomorrow at ${timeStr} (${tz})`;

  const month = resetDate.toLocaleString('en', { month: 'short' });
  const day = resetDate.getDate();
  return `${month} ${day} at ${timeStr} (${tz})`;
}

/**
 * A window's length, as the short label the status bar has room for.
 *
 * codex reports the window in seconds rather than naming it, so the name is
 * derived — that way a window length we have never seen still gets a sensible
 * label instead of being dropped.
 */
export function windowLabel(seconds: number | null | undefined): string | null {
  if (!seconds) return null;
  const hours = Math.round(seconds / 3600);
  if (hours >= 24 * 28) return `${Math.round(hours / (24 * 30))}mo`;
  if (hours >= 24 * 7) return `${Math.round(hours / (24 * 7))}wk`;
  if (hours >= 24) return `${Math.round(hours / 24)}d`;
  return `${hours}h`;
}

/** codex's { used_percent, limit_window_seconds, reset_at } → a gauge row. */
function windowRow(win: CodexWindow | null | undefined, name: string | null): CodexGaugeRow | null {
  if (!win || win.used_percent === null || win.used_percent === undefined) return null;
  const short = windowLabel(win.limit_window_seconds);
  return {
    kind: 'codex',
    runtime: 'codex',
    // The gauge shortens this itself; `short` is what it shows.
    short: short || 'Codex',
    label: name ? `${name} (${short || 'window'})` : `Codex ${short || 'usage'}`,
    model: name || null,
    percent: Math.floor(win.used_percent),
    reset: formatResetTime(win.reset_at || win.reset_after_seconds ? win.reset_at : null),
    severity: win.used_percent >= 90 ? 'high' : 'normal',
  };
}

/**
 * Flatten every limit the account reports into gauge rows.
 *
 * The account-wide limit comes first because it is the one that actually stops
 * work; per-model limits follow. Rows at 0% for a model never used are dropped,
 * or a Pro account would carry a row of empty bars for every model it has.
 */
export function transformUsageResponse(raw: CodexUsageResponse | null | undefined): CodexUsage {
  if (!raw) return {};
  const limits: CodexGaugeRow[] = [];

  const primary = windowRow(raw.rate_limit?.primary_window, null);
  if (primary) limits.push(primary);
  const secondary = windowRow(raw.rate_limit?.secondary_window, null);
  if (secondary) limits.push(secondary);

  for (const extra of raw.additional_rate_limits || []) {
    const name = extra.limit_name || extra.metered_feature || null;
    for (const key of ['primary_window', 'secondary_window'] as const) {
      const row = windowRow(extra.rate_limit?.[key], name);
      if (row && row.percent > 0) limits.push(row);
    }
  }

  const usage: CodexUsage = { runtime: 'codex' };
  if (limits.length) usage.limits = limits;
  if (raw.plan_type) usage.planType = raw.plan_type;
  if (raw.credits) {
    usage.credits = {
      balance: raw.credits.balance ?? null,
      unlimited: !!raw.credits.unlimited,
      hasCredits: !!raw.credits.has_credits,
    };
  }
  if (raw.rate_limit_reset_credits) {
    usage.resetCredits = raw.rate_limit_reset_credits.available_count ?? 0;
  }
  usage.limitReached = !!raw.rate_limit?.limit_reached;
  return usage;
}

export async function fetchUsage(): Promise<CodexUsageResponse | RateLimited | null> {
  const oauth = getOAuthToken();
  if (!oauth?.accessToken) return null;

  const headers: Record<string, string> = {
    'Authorization': `Bearer ${oauth.accessToken}`,
    'Content-Type': 'application/json',
    'originator': 'codex_cli_rs',
  };
  if (oauth.accountId) headers['chatgpt-account-id'] = oauth.accountId;

  const res = await fetch(USAGE_URL, { headers, signal: AbortSignal.timeout(10000) });

  if (res.status === 429) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '0', 10);
    return { _rateLimited: true, retryAfterSeconds: retryAfter };
  }
  if (!res.ok) {
    console.error('[codex-auth] Usage API error:', res.status, res.statusText);
    return null;
  }
  return await res.json() as CodexUsageResponse;
}

export async function fetchAndTransformUsage(): Promise<CodexUsage | RateLimited | { _error: true; message: string }> {
  try {
    const raw = await fetchUsage();
    if (raw === null) {
      return { _error: true, message: 'Could not fetch Codex usage (not signed in, or API error)' };
    }
    if ((raw as RateLimited | undefined)?._rateLimited) {
      return { _rateLimited: true, retryAfterSeconds: (raw as RateLimited).retryAfterSeconds };
    }
    return transformUsageResponse(raw as CodexUsageResponse);
  } catch (err) {
    return { _error: true, message: (err as Error).message };
  }
}
