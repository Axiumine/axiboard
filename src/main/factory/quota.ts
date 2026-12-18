// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// quota.ts — the usage window the software factory paces itself on. It reads the usage endpoint of the account a
// project's Claude runs under (one reading per config folder every minute) and says whether no new stage should start.
// When the endpoint answers 429 the last good reading stands in for it, but only while it is at most 15 minutes old: an
// older one is no reading, and no reading pauses the factory (fail closed).
import type { FactorySettings, QuotaView } from '../../common/factory/types';

interface QuotaDeps {
  /** claude-auth.ts fetchUsage */
  fetchUsage(configDir: string | null): Promise<unknown>;
  configDirOf(projectId: string): string | null;
  settings(projectId: string): FactorySettings;
  now(): number;
}

interface Reading {
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
}

/** A reading the endpoint really gave, and when. */
interface Good {
  at: number;
  reading: Reading;
}

/** What is kept for a config folder: when it was asked, what that gave, and the last good reading. */
interface Entry {
  at: number;
  reading: Reading | null;
  lastGood: Good | null;
}

const CACHE_MS = 60_000;
/** A reading older than this does not stand in for an answer of 429. */
const STALE_MS = 15 * 60_000;
/** The week is at this percent: no new stage, whatever the 5-hour window says. */
const WEEK_PAUSE_PERCENT = 95;
/** The cache key of the default config folder. */
const DEFAULT_KEY = '\0default';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isPercent = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** An ISO time from an ISO text or from epoch seconds; null for anything else. */
function toIso(value: unknown): string | null {
  let ms = Number.NaN;
  if (typeof value === 'number') ms = value * 1000;
  else if (typeof value === 'string') ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

interface Window {
  percent: number;
  resetsAt: string | null;
}

/** The window of a bucket (`five_hour`: utilization) or of a `limits` row (percent) that has a percent. */
function windowIn(found: unknown, key: 'utilization' | 'percent'): Window | null {
  const percent = isRecord(found) ? found[key] : undefined;
  return isRecord(found) && isPercent(percent) ? { percent, resetsAt: toIso(found.resets_at) } : null;
}

/** The window of the named bucket of the answer, or else the one of its `limits` row of that kind. */
function windowOf(raw: Record<string, unknown>, name: string, kind: string): Window | null {
  const rows: unknown[] = Array.isArray(raw.limits) ? raw.limits : [];
  const row = rows.find((one) => isRecord(one) && one.kind === kind && windowIn(one, 'percent') !== null);
  return windowIn(raw[name], 'utilization') ?? windowIn(row, 'percent');
}

/**
 * The reading in a usage answer, or null when neither window is in it. The 5-hour window is `five_hour` or a `limits` row of
 * kind `session`, the week is `seven_day` or a row of kind `weekly_all`: the answer of today has only the week.
 */
function readingOf(raw: unknown): Reading | null {
  if (!isRecord(raw)) return null;
  const session = windowOf(raw, 'five_hour', 'session');
  const week = windowOf(raw, 'seven_day', 'weekly_all');
  const known = session ?? week;
  if (known === null) return null;
  return { sessionPercent: session?.percent ?? null, weekPercent: week?.percent ?? null, resetsAt: known.resetsAt };
}

const isRateLimited = (raw: unknown): boolean => isRecord(raw) && raw._rateLimited === true;

/** Asks for the usage: a reading, null for a failed ask or an unreadable answer, or 'limited' for a 429. */
async function ask(deps: QuotaDeps, configDir: string | null): Promise<Reading | 'limited' | null> {
  let raw: unknown;
  try {
    raw = await deps.fetchUsage(configDir);
  } catch {
    return null;
  }
  return isRateLimited(raw) ? 'limited' : readingOf(raw);
}

/** The last good reading while it is recent enough to stand in for a 429, otherwise nothing. */
function standIn(lastGood: Good | null, now: number): Reading | null {
  return lastGood !== null && now - lastGood.at <= STALE_MS ? lastGood.reading : null;
}

function viewOf(reading: Reading | null, settings: FactorySettings): QuotaView {
  if (reading === null) return { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: settings.runWithoutQuota ? null : 'unreadable' };
  const { sessionPercent: session, weekPercent: week } = reading;
  const full = (session !== null && session >= settings.quotaPausePercent) || (week !== null && week >= WEEK_PAUSE_PERCENT);
  return { sessionPercent: reading.sessionPercent, weekPercent: reading.weekPercent, resetsAt: reading.resetsAt, pausedBy: full ? 'quota' : null };
}

export function createQuotaGate(deps: QuotaDeps) {
  const cache = new Map<string, Entry>();

  async function check(projectId: string): Promise<QuotaView> {
    const configDir = deps.configDirOf(projectId);
    const key = configDir ?? DEFAULT_KEY;
    const known = cache.get(key);
    if (known && deps.now() - known.at < CACHE_MS) return viewOf(known.reading, deps.settings(projectId));
    const at = deps.now();
    const asked = await ask(deps, configDir);
    const old = known?.lastGood ?? null;
    const fresh = asked !== 'limited' && asked !== null ? { at, reading: asked } : null;
    const reading = asked === 'limited' ? standIn(old, at) : asked;
    cache.set(key, { at, reading, lastGood: fresh ?? old });
    return viewOf(reading, deps.settings(projectId));
  }

  return { check };
}
