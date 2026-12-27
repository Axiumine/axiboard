// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The usage of a Claude account as the app asks for it: one question to the usage endpoint for each account every minute,
// whoever asks. The status bar (ipc/app.ts, get-usage) reads it as the usage it shows, the software factory's quota gate
// (app/factory-wiring.ts) as the answer of the endpoint itself, and both are served by the same question: the endpoint
// limits how often it may be asked, and a project that is paced on the quota must not use up the status bar's turn.
//
// Who can do with an older answer takes the last one the app had, whoever asked (`recentUsage`): the Overview of a project,
// which so asks for itself only what nobody asked for as long as the status bar waits between two questions.
import type { fetchUsage as FetchUsage } from './claude-auth';
import { fetchUsage, transformUsageAnswer } from './claude-auth';
import { fetchUsage as fetchCodexUsage, isRateLimited, lastUsage as lastCodexUsage, type UsageAsked } from './codex-auth';
import { messageOf } from '../common/unknown-values';

/** How long an answer is kept. */
const MAX_AGE_MS = 60 * 1000;
/** How long the status bar waits between two questions (status-bar.ts): an answer is recent for as long. */
const RECENT_MS = 5 * 60 * 1000;
/** The key of the app's own account (no config folder). */
const OWN = '\0own';

type Raw = Awaited<ReturnType<typeof FetchUsage>>;

interface UsageCacheDeps {
  /** claude-auth.ts fetchUsage */
  fetchRaw(configDir: string | undefined): Promise<Raw>;
  /** claude-auth.ts transformUsageAnswer */
  transform(raw: Raw): object;
  now(): number;
}

interface UsageCache {
  /** The answer of the usage endpoint for an account (`null`: the app's own); a rejection is the endpoint's failure. */
  raw: (configDir: string | null | undefined, force?: boolean) => Promise<Raw>;
  /** The usage as the status bar shows it; never rejects (a failure is an answer with `_error`). */
  transformed: (configDir: string | null | undefined, force?: boolean) => Promise<object>;
  /** The last question about an account, whoever asked it. */
  last: (configDir: string | null | undefined) => UsageAsked<Raw> | null;
}

/** How long to wait after a question before the next one: less when it failed, and as long as the endpoint says when it was asked too often. */
function waitAfter(answer: object | null): number {
  if (answer === null) return MAX_AGE_MS;
  return isRateLimited(answer) ? Math.max(MAX_AGE_MS, answer.retryAfterSeconds * 1000) : RECENT_MS;
}

/** The answer of the last question while it is recent, else that of a new one. It rejects as the question does. */
async function recentUsage<T extends object | null>(last: UsageAsked<T> | null, ask: () => Promise<T>, now: number): Promise<T> {
  if (!last) return ask();
  const answer = await last.answer.catch(() => null);
  const isRecent = now - last.at < waitAfter(answer);
  // One that failed says why once more.
  return isRecent ? last.answer : ask();
}

function createUsageCache(deps: UsageCacheDeps): UsageCache {
  const kept = new Map<string, UsageAsked<Raw>>();

  function raw(configDir: string | null | undefined, force = false): Promise<Raw> {
    const key = configDir ?? OWN;
    const known = kept.get(key);
    if (known !== undefined && !force && deps.now() - known.at < MAX_AGE_MS) return known.answer;
    const fresh = { at: deps.now(), answer: deps.fetchRaw(configDir ?? undefined) };
    kept.set(key, fresh);
    return fresh.answer;
  }

  async function transformed(configDir: string | null | undefined, force = false): Promise<object> {
    try {
      return deps.transform(await raw(configDir, force));
    } catch (err) {
      return { _error: true, message: messageOf(err) };
    }
  }

  return { raw, transformed, last: (configDir) => kept.get(configDir ?? OWN) ?? null };
}

/** The one the app uses: the status bar and the factory share it. */
const claudeUsage = createUsageCache({ fetchRaw: fetchUsage, transform: transformUsageAnswer, now: () => Date.now() });

/** What the app knows of the plan of a Claude account, and of the one Codex is signed in to, without asking more often than it does already. */
const recentClaudeUsage = (configDir: string | null): Promise<Raw> => recentUsage(claudeUsage.last(configDir), () => claudeUsage.raw(configDir), Date.now());
const recentCodexUsage = (): ReturnType<typeof fetchCodexUsage> => recentUsage(lastCodexUsage(), fetchCodexUsage, Date.now());

export type { UsageCache, UsageCacheDeps };
export { claudeUsage, createUsageCache, recentClaudeUsage, recentCodexUsage };
