// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// quota.ts — the usage window the software factory paces itself on. It reads the usage of the account a project's Claude
// runs under and says whether no new stage should start. How often the CLI itself is asked is up to usage-cache.ts: here an
// answer is only looked at again after a minute. When there is none, the last good reading stands in for it, but only while
// it is at most 15 minutes old and for the windows that did not start again since: an older one is no reading, and no
// reading pauses the factory (fail closed). The last good reading is kept in the factory store too, so a new process (the
// app was restarted) has a stand-in before its first answer.
import type { FactorySettings, QuotaView, StageProvider } from '../../common/factory/types';
import { isList } from '../../common/unknown-values';

export interface QuotaDeps {
  /** usage-cache.ts: the usage, with when it was read (`readAt`). */
  fetchUsage(configDir?: string | null): Promise<unknown>;
  /** The account of a project: null is ~/.claude, undefined the one the app was started for. */
  configDirOf(projectId: string): string | null | undefined;
  settings(projectId: string): FactorySettings;
  now(): number;
  /** Where the last good reading of each config folder is kept across restarts (the factory store); none keeps it in memory only. */
  stored?: {
    load(key: string): unknown;
    save(key: string, good: Good): void;
  };
}

interface Reading {
  sessionPercent: number | null;
  weekPercent: number | null;
  resetsAt: string | null;
}

/** A reading the CLI really gave, and when. */
interface Good {
  at: number;
  reading: Reading;
}

/** What is kept for a config folder: when it was asked, and the last good reading. */
interface Entry {
  at: number;
  lastGood: Good | null;
}

const CACHE_MS = 60_000;
/** A reading older than this does not stand in for an answer. */
const STALE_MS = 15 * 60_000;
/** The week is at this percent: no new stage, whatever the 5-hour window says. */
const WEEK_PAUSE_PERCENT = 95;
/** The cache key of ~/.claude, and what comes before the folder in that of the account the app was started for: another start may be for another. */
const DEFAULT_KEY = '\0default';
const OWN_KEY = '\0own';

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
  const rows = isList(raw.limits) ? raw.limits : [];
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

/** Asks for the usage: a reading with when it was read, `at` when the answer does not say, or null for a failed ask or an unreadable answer. */
async function ask(deps: QuotaDeps, configDir: string | null | undefined, at: number): Promise<Good | null> {
  let raw: unknown;
  try {
    raw = await deps.fetchUsage(configDir);
  } catch {
    return null;
  }
  const reading = readingOf(raw);
  return reading && { at: isRecord(raw) && isPercent(raw.readAt) ? raw.readAt : at, reading };
}

/** A reading of the shape the gate keeps, or null; what the store gave is not trusted. */
function goodOf(raw: unknown): Good | null {
  if (!isRecord(raw) || !isPercent(raw.at) || !isRecord(raw.reading)) return null;
  const { sessionPercent: session, weekPercent: week, resetsAt } = raw.reading;
  const percentOrNull = (value: unknown): value is number | null => value === null || isPercent(value);
  if (!percentOrNull(session) || !percentOrNull(week) || (resetsAt !== null && typeof resetsAt !== 'string')) return null;
  return { at: raw.at, reading: { sessionPercent: session, weekPercent: week, resetsAt } };
}

/** What the last good reading still says: nothing when it is too old, and nothing of the window that started again since. */
function standIn(lastGood: Good | null, now: number): Reading | null {
  if (lastGood === null || now - lastGood.at > STALE_MS) return null;
  const { sessionPercent: session, weekPercent: week, resetsAt } = lastGood.reading;
  if (resetsAt === null || Date.parse(resetsAt) > now) return lastGood.reading;
  // The reset is the one of the 5-hour window when there is one (readingOf): of the week it only says how full it is.
  return session !== null && week !== null ? { sessionPercent: null, weekPercent: week, resetsAt: null } : null;
}

function viewOf(reading: Reading | null, settings: FactorySettings): QuotaView {
  if (reading === null) return { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: settings.runWithoutQuota ? null : 'unreadable' };
  const { sessionPercent: session, weekPercent: week } = reading;
  const full = (session !== null && session >= settings.quotaPausePercent) || (week !== null && week >= WEEK_PAUSE_PERCENT);
  return { sessionPercent: reading.sessionPercent, weekPercent: reading.weekPercent, resetsAt: reading.resetsAt, pausedBy: full ? 'quota' : null };
}

export function createQuotaGate(deps: QuotaDeps) {
  const cache = new Map<string, Entry>();

  /** What the store kept for a config folder; nothing when it has none or cannot be read. */
  function remembered(key: string): Good | null {
    try {
      return goodOf(deps.stored?.load(key));
    } catch {
      return null;
    }
  }

  function remember(key: string, good: Good): void {
    try {
      deps.stored?.save(key, good);
    } catch {
      // The reading is still in memory: a store that cannot be written only loses the stand-in of the next start.
    }
  }

  /** The entry of a config folder; a new process starts from the reading the store kept, never asked yet. */
  function entryOf(key: string): Entry {
    const known = cache.get(key) ?? { at: Number.NEGATIVE_INFINITY, lastGood: remembered(key) };
    cache.set(key, known);
    return known;
  }

  async function check(projectId: string): Promise<QuotaView> {
    const configDir = deps.configDirOf(projectId);
    const key = configDir === undefined ? `${OWN_KEY}${process.env.CLAUDE_CONFIG_DIR ?? ''}` : (configDir ?? DEFAULT_KEY);
    let known = entryOf(key);
    const at = deps.now();
    if (at - known.at >= CACHE_MS) {
      const good = await ask(deps, configDir, at);
      if (good !== null) remember(key, good);
      known = { at, lastGood: good ?? known.lastGood };
      cache.set(key, known);
    }
    return viewOf(standIn(known.lastGood, deps.now()), deps.settings(projectId));
  }

  return { check };
}

/** What a provider that has no usage to read says: it does not pause the factory by itself. */
const NOT_MEASURED: QuotaView = { sessionPercent: null, weekPercent: null, resetsAt: null, pausedBy: null };

/** A source of the usage of one provider's account. */
interface QuotaSource {
  check(projectId: string): Promise<QuotaView>;
}

/**
 * One quota source for each provider: the usage window a stage waits for is the one of the provider it runs on (Claude Code's
 * when no provider is named). A provider with no source reads nothing and never pauses by itself: an error of its own does.
 */
export function createQuotaSources(sources: Partial<Record<StageProvider, QuotaSource>>): { check(projectId: string, provider?: StageProvider): Promise<QuotaView> } {
  return {
    check: (projectId, provider = 'claude') => sources[provider]?.check(projectId) ?? Promise.resolve(NOT_MEASURED),
  };
}
