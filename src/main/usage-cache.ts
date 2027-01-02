// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of the plans is used, as the app asks for it: the CLI of each account answers (claude-usage.ts,
// codex-app-server.ts), every five minutes at most and only when somebody asks. The status bar and Stats (ipc/app-usage.ts),
// the quota gates of the software factory, of the merge queue and of the agents, and the Overview all read the same answer,
// which carries when it was read (`readAt`).
//
// A CLI takes seconds and hundreds of MB, so one runs at a time in the whole app, and who asks for an account that is being
// read waits for that answer. One that fails is not asked again at once (after a minute, once, when it only lacked the
// limits). What was read last stands in for it while it is recent, without the limits that started again since.
import { setTimeout as wait } from 'node:timers/promises';
import { messageOf } from '../common/unknown-values';
import { transformUsageResponse as claudeShown } from './claude-auth';
import { claudeStillOpen, readClaudeUsage } from './claude-usage';
import { codexStillOpen, readCodexUsage } from './codex-app-server';
import { transformUsageResponse as codexShown } from './codex-auth';
import { logUsage, NotThisTime, NoUsage, usageSource } from './usage-source';

/** Also what is between two readings when the user asks for one. */
const MINUTE_MS = 60_000;
/** Five minutes, less what the timer of the status bar (status-bar.ts), which is as long, may be early by. */
const EVERY_MS = 5 * MINUTE_MS - 5000;
/** From the second failure in a row on, once no answer stands in any longer: the gates that read it would open. */
const FAILING_MS = 15 * MINUTE_MS;
/** An older answer says nothing of now. */
const VALID_MS = 15 * MINUTE_MS;
/** The key of ~/.claude, which no folder names. */
const HOME = '\0home';

interface UsageCacheDeps<T extends object> {
  /** What the CLI is called in the log. */
  name: string;
  /** Asks the CLI of an account; it rejects with why there is no usage (NoUsage). */
  read: (configDir: string | null) => Promise<T>;
  /** The account the app itself was started for, when it can be another than ~/.claude. */
  own?: () => string | null;
  /** The usage without the limits that started again, null when none is left. */
  stillOpen: (usage: T, now: number) => T | null;
  /** The usage as the status bar shows it. */
  transform: (usage: T) => object;
  now?: () => number;
  log?: (line: string) => void;
}

type Dated<T> = T & { readAt: number };

/** `configDir` is as in claude-accounts.ts: null is ~/.claude. Left out, it is the account the app was started for. */
interface UsageCache<T extends object> {
  /** The usage as the CLI gave it; it rejects with why there is none. */
  raw: (configDir?: string | null, isByHand?: boolean) => Promise<Dated<T>>;
  /** The same for who cannot wait for a CLI: the last answer, while a new one is read. */
  latest: (configDir?: string | null) => Promise<Dated<T>>;
  /** The usage as the status bar shows it; never rejects (a failure is an answer with `_error`). `waitMs`: how long who asks waits for a CLI. */
  transformed: (configDir?: string | null, isByHand?: boolean, waitMs?: number) => Promise<object>;
}

/** What is known of an account. */
interface Kept<T> {
  askedAt: number;
  failures: number;
  /** It lacked the limits: it is asked once more before that counts as a failure. */
  isOnceMore: boolean;
  /** The last answer still held when a reading that failed was started: it is asked again as soon as that one holds no more. */
  hadLast: boolean;
  reading: Promise<void> | null;
  good: { usage: T; readAt: number } | null;
  /** Why there is nothing to show, when there is not. */
  why: unknown;
}

let turn: Promise<void> = Promise.resolve();

/** One CLI at a time, whichever it is; `task` never rejects. */
function inTurn(task: () => Promise<void>): Promise<void> {
  turn = turn.then(task);
  return turn;
}

type Asked<T extends object> = Required<Pick<UsageCacheDeps<T>, 'name' | 'read' | 'stillOpen' | 'now' | 'log'>>;

/** One reading of an account, kept with its outcome; it never rejects. */
async function ask<T extends object>({ name, read, stillOpen, now, log }: Asked<T>, configDir: string | null, kept: Kept<T>): Promise<void> {
  const since = now();
  const took = (): string => `in ${((now() - since) / 1000).toFixed(1)} s`;
  kept.hadLast = lastOf(kept, stillOpen, since) !== null;
  try {
    kept.good = { usage: await read(configDir), readAt: now() };
    kept.failures = 0;
    kept.isOnceMore = false;
    kept.hadLast = false;
    kept.why = new NoUsage(`The limits of ${name} started again since they were read. They are read again in a few minutes.`);
    log(`[usage] ${name}: read ${took()}`);
  } catch (error) {
    kept.isOnceMore = error instanceof NotThisTime && !kept.isOnceMore && kept.failures === 0;
    if (!kept.isOnceMore) kept.failures += 1;
    // The words of an error nobody expected may name a folder.
    kept.why = error instanceof NoUsage ? error : new NoUsage(`The usage of ${name} could not be read.`);
    log(`[usage] ${name}: not read ${took()}: ${messageOf(kept.why)}`);
  }
  kept.reading = null;
}

/** The last good answer, while it still says something of now. */
function lastOf<T extends object>({ good }: Kept<T>, stillOpen: UsageCacheDeps<T>['stillOpen'], at: number): Dated<T> | null {
  if (!good || at - good.readAt > VALID_MS) return null;
  const open = stillOpen(good.usage, at);
  return open && { ...open, readAt: good.readAt };
}

function keptIn<T>(accounts: Map<string, Kept<T>>, configDir: string | null): Kept<T> {
  const key = configDir ?? HOME;
  const kept = accounts.get(key) ?? { askedAt: Number.NEGATIVE_INFINITY, failures: 0, isOnceMore: false, hadLast: false, reading: null, good: null, why: null };
  accounts.set(key, kept);
  return kept;
}

/** How long after it was asked a CLI is asked again. `hasLast`: the last answer still stands in for it. */
function pauseOf({ failures, isOnceMore, hadLast }: Kept<unknown>, hasLast: boolean, isByHand: boolean): number {
  if (isByHand || isOnceMore || (hadLast && !hasLast)) return MINUTE_MS;
  return failures > 1 && !hasLast ? FAILING_MS : EVERY_MS;
}

/** What is read, or what is known once `waitMs` have gone by. */
function within<T>(reading: Promise<T>, waitMs: number | undefined, known: () => T): Promise<T> {
  return waitMs === undefined ? reading : Promise.race([reading, wait(waitMs, undefined, { ref: false }).then(known)]);
}

function createUsageCache<T extends object>({ name, read, own = () => null, stillOpen, transform, now = () => Date.now(), log = logUsage }: UsageCacheDeps<T>): UsageCache<T> {
  const accounts = new Map<string, Kept<T>>();
  const keptOf = (configDir: string | null): Kept<T> => keptIn(accounts, configDir);

  /** Asks the CLI when it is time to; it ends when there is nothing more to wait for. */
  function refresh(configDir: string | null, isByHand: boolean): Promise<void> {
    const kept = keptOf(configDir);
    if (kept.reading) return kept.reading;
    if (now() - kept.askedAt < pauseOf(kept, lastOf(kept, stillOpen, now()) !== null, isByHand)) return Promise.resolve();
    kept.askedAt = now();
    kept.reading = inTurn(() => ask({ name, read, stillOpen, now, log }, configDir, kept));
    return kept.reading;
  }

  /** The last answer, while it holds; without one it throws `why`, or what the last reading ended with. */
  function known(configDir: string | null, why?: NoUsage): Dated<T> {
    const kept = keptOf(configDir);
    const last = lastOf(kept, stillOpen, now());
    if (!last) throw why ?? kept.why;
    return last;
  }

  async function raw(configDir: string | null = own(), isByHand = false): Promise<Dated<T>> {
    await refresh(configDir, isByHand);
    return known(configDir);
  }

  async function latest(configDir: string | null = own()): Promise<Dated<T>> {
    const last = lastOf(keptOf(configDir), stillOpen, now());
    const next = raw(configDir);
    if (!last) return next;
    next.catch(() => {}); // it is for the next time, which says why it failed
    return last;
  }

  async function transformed(configDir: string | null = own(), isByHand = false, waitMs?: number): Promise<object> {
    try {
      const late = new NoUsage(`${name} is still being asked. Look again in a minute.`);
      const usage = await within(raw(configDir, isByHand), waitMs, () => known(configDir, late));
      return { ...transform(usage), readAt: usage.readAt };
    } catch (error) {
      return { _error: true, message: messageOf(error) };
    }
  }

  return { raw, latest, transformed };
}

/** The ones the app uses. */
const claudeUsage = createUsageCache({
  name: 'Claude Code',
  read: async (configDir) => readClaudeUsage(configDir, usageSource()),
  own: () => process.env.CLAUDE_CONFIG_DIR || null,
  stillOpen: claudeStillOpen,
  transform: claudeShown,
});
const codexUsage = createUsageCache({ name: 'Codex', read: async () => readCodexUsage(usageSource()), stillOpen: codexStillOpen, transform: codexShown });

export { claudeUsage, codexUsage, createUsageCache };
