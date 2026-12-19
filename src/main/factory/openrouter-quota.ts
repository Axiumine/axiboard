// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// openrouter-quota.ts: what is left on the OpenRouter key, for the gate that paces the factory. GET /api/v1/key (with the key)
// gives `limit_remaining` (USD left under the spending limit set on the key, null with no limit) and, for the free models, the
// requests used today (UTC) against the daily limit (50 with fewer than 10 credits bought, 1000 with more). An exhausted limit
// pauses OpenCode only: Claude Code and Codex go on. A key that cannot be read does not pause anything: OpenRouter's own answer
// to a run (a 402 or a 429) pauses it then (opencode-runner.ts onLimit).

type Dict = Record<string, unknown>;

interface OpenRouterReading {
  /** USD left under the spending limit of the key; null when the key has no limit. */
  limitRemaining: number | null;
  limitResetAt: string | null;
  /** Requests to free models today: null when OpenRouter does not say. */
  freeRemaining: number | null;
  freeLimit: number | null;
}

interface QuotaDeps {
  fetch: (url: string, init: { signal: AbortSignal; headers: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** The saved key, or null (read from the keychain, which may take a moment). */
  key: () => Promise<string | null>;
  now: () => number;
}

/** Why OpenCode should not start a stage, and until when (an ISO time, or null when it is not known). */
interface OpenRouterPause {
  reason: string;
  until: string | null;
}

const URL_KEY = 'https://openrouter.ai/api/v1/key';
const CACHE_MS = 60_000;
const FETCH_TIMEOUT_MS = 10_000;
const DAY_MS = 24 * 60 * 60 * 1000;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const numberOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** The reading in an answer of /key (its fields sit under `data`), or null when it is not one. */
function readingOf(answer: unknown): OpenRouterReading | null {
  const data = isDict(answer) && isDict(answer.data) ? answer.data : answer;
  if (!isDict(data)) return null;
  const free = isDict(data.free_model_daily_requests) ? data.free_model_daily_requests : {};
  const reset = typeof data.limit_reset === 'string' && !Number.isNaN(Date.parse(data.limit_reset)) ? new Date(data.limit_reset).toISOString() : null;
  return { limitRemaining: numberOf(data.limit_remaining), limitResetAt: reset, freeRemaining: numberOf(free.remaining), freeLimit: numberOf(free.limit) };
}

/** The next midnight UTC: where the free requests of the day start again. */
const nextUtcMidnight = (now: number): string => new Date((Math.floor(now / DAY_MS) + 1) * DAY_MS).toISOString();

function createOpenRouterQuota(deps: QuotaDeps): {
  read: () => Promise<OpenRouterReading | null>;
  pause: (usesFreeModel: boolean) => Promise<OpenRouterPause | null>;
} {
  let kept: { at: number; key: string; reading: OpenRouterReading | null } | null = null;

  async function ask(key: string): Promise<OpenRouterReading | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const answer = await deps.fetch(URL_KEY, { signal: controller.signal, headers: { authorization: `Bearer ${key}`, accept: 'application/json' } });
      return answer.ok ? readingOf(await answer.json()) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  /** The reading of the saved key: asked once a minute, null with no key or when OpenRouter does not answer. */
  async function read(): Promise<OpenRouterReading | null> {
    const key = await deps.key();
    if (key === null) return null;
    const at = deps.now();
    if (kept === null || kept.key !== key || at - kept.at >= CACHE_MS) kept = { at, key, reading: await ask(key) };
    return kept.reading;
  }

  async function pause(usesFreeModel: boolean): Promise<OpenRouterPause | null> {
    const reading = await read();
    if (reading === null) return null;
    if (usesFreeModel && reading.freeRemaining !== null && reading.freeRemaining <= 0) {
      return { reason: 'The free requests of OpenRouter for today are used up.', until: nextUtcMidnight(deps.now()) };
    }
    if (!usesFreeModel && reading.limitRemaining !== null && reading.limitRemaining <= 0) {
      return { reason: 'The OpenRouter key has reached its spending limit.', until: reading.limitResetAt };
    }
    return null;
  }

  return { read, pause };
}

export { createOpenRouterQuota };
export type { OpenRouterPause, OpenRouterReading, QuotaDeps };
