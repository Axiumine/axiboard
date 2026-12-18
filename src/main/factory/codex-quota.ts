// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// codex-quota.ts: the usage window the software factory paces its Codex stages on. With a ChatGPT login it reads the usage
// endpoint of the account (codex-auth.ts) and gives it to the same gate Claude Code's usage goes through (one reading a
// minute, the last good one standing in for a 429 for 15 minutes, fail closed when nothing can be read). With an API key there
// is nothing to read: the credit of the key shows only on the provider's site, so the gate never pauses by itself and the
// first "quota used up" error of a run does (engine-provider.ts).
import type { FactorySettings, QuotaView } from '../../common/factory/types';
import { createQuotaGate } from './quota';
import type { QuotaDeps } from './quota';

interface CodexQuotaDeps {
  /** codex-auth.ts fetchUsage: the usage of the ChatGPT account, null when it cannot be read, or { _rateLimited } for a 429. */
  fetchUsage(): Promise<unknown>;
  /** How Codex is logged in on this computer. */
  authMode(): 'chatgpt' | 'apikey' | null;
  settings(projectId: string): FactorySettings;
  now(): number;
  /** Where the last good reading is kept across restarts (the factory store); none keeps it in memory only. */
  stored?: NonNullable<QuotaDeps['stored']>;
}

type Dict = Record<string, unknown>;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The window of 5 hours is the one of up to 6 hours; the week is one of 6 days or more. */
const SESSION_MAX_SECONDS = 6 * 3600;
const WEEK_MIN_SECONDS = 6 * 86_400;
const WINDOWS = ['primary_window', 'secondary_window'] as const;
const STORE_PREFIX = 'codex:';

/** When a window resets, as an ISO time: from `reset_at` (ISO, or epoch seconds or milliseconds) or `reset_after_seconds`. */
function resetOf(window: Dict, now: number): string | null {
  const at = window.reset_at;
  if (typeof at === 'string') return at;
  if (isNumber(at)) return new Date(at > 1e12 ? at : at * 1000).toISOString();
  return isNumber(window.reset_after_seconds) ? new Date(now + window.reset_after_seconds * 1000).toISOString() : null;
}

/** One window of the answer, as Claude Code's usage answer writes a window; null when it has no percent. */
function windowOf(window: unknown, full: boolean, now: number): { seconds: number; utilization: number; resets_at: string | null } | null {
  if (!isDict(window) || !isNumber(window.used_percent)) return null;
  return {
    seconds: isNumber(window.limit_window_seconds) ? window.limit_window_seconds : 0,
    utilization: full ? 100 : window.used_percent,
    resets_at: resetOf(window, now),
  };
}

/**
 * The usage answer of a ChatGPT account (`rate_limit.primary_window` and `secondary_window`, each with the length of its window)
 * as the one of Claude Code's endpoint (`five_hour` and `seven_day`), so that one gate reads both. A limit that is reached
 * counts as every window full. Anything that is not an answer (null, a 429) goes through for the gate to see.
 */
function usageAsClaude(raw: unknown, now: number): unknown {
  if (!isDict(raw) || raw._rateLimited === true || !isDict(raw.rate_limit)) return raw;
  const limit = raw.rate_limit;
  const full = limit.limit_reached === true;
  const windows = WINDOWS.flatMap((name) => windowOf(limit[name], full, now) ?? []);
  const session = windows.find((window) => window.seconds > 0 && window.seconds <= SESSION_MAX_SECONDS);
  const week = windows.find((window) => window.seconds >= WEEK_MIN_SECONDS);
  const given = (window: typeof session): Dict | undefined => (window === undefined ? undefined : { utilization: window.utilization, resets_at: window.resets_at });
  // A reached limit with no window to show it is still a full one.
  return { five_hour: given(session) ?? (full && week === undefined ? { utilization: 100, resets_at: null } : undefined), seven_day: given(week) };
}

const NOT_MEASURED: QuotaView = { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };

function createCodexQuotaGate(deps: CodexQuotaDeps): { check(projectId: string): Promise<QuotaView> } {
  const stored = deps.stored;
  const gate = createQuotaGate({
    fetchUsage: async () => usageAsClaude(await deps.fetchUsage(), deps.now()),
    configDirOf: () => null,
    settings: (projectId) => deps.settings(projectId),
    now: () => deps.now(),
    ...(stored === undefined ? {} : { stored: { load: (key) => stored.load(`${STORE_PREFIX}${key}`), save: (key, good) => stored.save(`${STORE_PREFIX}${key}`, good) } }),
  });
  return { check: (projectId) => (deps.authMode() === 'apikey' ? Promise.resolve(NOT_MEASURED) : gate.check(projectId)) };
}

export { createCodexQuotaGate };
export type { CodexQuotaDeps };
