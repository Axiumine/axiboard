// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the codex CLI is signed in, and how much of its plan is used as the status bar and Stats show it, from what Codex
// answers (codex-app-server.ts).

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fieldsOf, isList } from '../common/unknown-values';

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

/** A field of what a program wrote, as text. */
export const asText = (value: unknown): string => String(value);

export function codexHome(): string {
  return process.env.CODEX_HOME ? path.resolve(process.env.CODEX_HOME) : path.join(os.homedir(), '.codex');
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
function dateOf(value: unknown): Date {
  if (typeof value === 'string') return new Date(value);
  const time = Number(value);
  return new Date(time > 1e12 ? time : time * 1000);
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
export function formatResetTime(value: unknown): string | null {
  if (!value) return null;
  const resetDate = dateOf(value);
  if (isNaN(resetDate.getTime())) return null;
  const now = new Date();
  const timeStr = clockTime(resetDate);

  const tz =
    Intl.DateTimeFormat('en', { timeZoneName: 'short' })
      .formatToParts(resetDate)
      .find((p) => p.type === 'timeZoneName')?.value || '';

  // Which calendar day it lands on, not how far away it is: a reset 8 hours
  // from 11pm is tomorrow, and a bare "7am" would read as one that has passed.
  // Rounded, so a DST day of 23 or 25 hours still counts as one day.
  const startOfDay = (d: Date) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x.getTime();
  };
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
export function windowLabel(seconds: unknown): string | null {
  if (!seconds) return null;
  const hours = Math.round(Number(seconds) / 3600);
  if (hours >= 24 * 28) return `${Math.round(hours / (24 * 30))}mo`;
  if (hours >= 24 * 7) return `${Math.round(hours / (24 * 7))}wk`;
  if (hours >= 24) return `${Math.round(hours / 24)}d`;
  return `${hours}h`;
}

/** What a gauge row is called: after its model with the window's length, or after Codex. */
function rowLabel(name: string | null, short: string | null): string {
  return name ? `${name} (${short || 'window'})` : `Codex ${short || 'usage'}`;
}

/** codex's { used_percent, limit_window_seconds, reset_at } → a gauge row. */
function windowRow(value: unknown, name: string | null): CodexGaugeRow | null {
  const win = fieldsOf(value);
  if (win.used_percent === null || win.used_percent === undefined) return null;
  const used = Number(win.used_percent);
  const short = windowLabel(win.limit_window_seconds);
  return {
    kind: 'codex',
    runtime: 'codex',
    // The gauge shortens this itself; `short` is what it shows.
    short: short || 'Codex',
    label: rowLabel(name, short),
    model: name || null,
    percent: Math.floor(used),
    reset: formatResetTime(win.reset_at || win.reset_after_seconds ? win.reset_at : null),
    severity: used >= 90 ? 'high' : 'normal',
  };
}

/**
 * Flatten every limit the account reports into gauge rows.
 *
 * The account-wide limit comes first because it is the one that actually stops
 * work; per-model limits follow. Rows at 0% for a model never used are dropped,
 * or a Pro account would carry a row of empty bars for every model it has.
 */
export function transformUsageResponse(raw: unknown): CodexUsage {
  if (!raw) return {};
  const body = fieldsOf(raw);
  const main = fieldsOf(body.rate_limit);
  const limits: CodexGaugeRow[] = [];

  const primary = windowRow(main.primary_window, null);
  if (primary) limits.push(primary);
  const secondary = windowRow(main.secondary_window, null);
  if (secondary) limits.push(secondary);
  limits.push(...extraRows(body.additional_rate_limits));

  const usage: CodexUsage = { runtime: 'codex' };
  if (limits.length) usage.limits = limits;
  if (body.plan_type) usage.planType = asText(body.plan_type);
  if (body.credits) {
    const credits = fieldsOf(body.credits);
    usage.credits = {
      balance: credits.balance ?? null,
      unlimited: !!credits.unlimited,
      hasCredits: !!credits.has_credits,
    };
  }
  if (body.rate_limit_reset_credits) {
    usage.resetCredits = Number(fieldsOf(body.rate_limit_reset_credits).available_count ?? 0);
  }
  usage.limitReached = !!main.limit_reached;
  return usage;
}

/** The rows of the limits a model or a feature has of its own, those in use. */
function extraRows(extras: unknown): CodexGaugeRow[] {
  const rows: CodexGaugeRow[] = [];
  for (const extra of isList(extras) ? extras : []) {
    const { limit_name: limitName, metered_feature: feature, rate_limit: rate } = fieldsOf(extra);
    const named = limitName || feature;
    for (const key of ['primary_window', 'secondary_window']) {
      const row = windowRow(fieldsOf(rate)[key], named ? asText(named) : null);
      if (row && row.percent > 0) rows.push(row);
    }
  }
  return rows;
}
