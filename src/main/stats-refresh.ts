// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';
import { isRecord } from '../common/unknown-values';
import { present } from '../common/present';

/** A pty-like session: what node-pty's spawn gives back. */
interface Disposable {
  dispose(): void;
}

interface StatsPty {
  onData(listener: (data: string) => void): Disposable | undefined;
  onExit(listener: () => void): Disposable | undefined;
  write(data: string): void;
  kill(): void;
}

export interface RunStatsCommandOptions {
  spawn: (shell: string, args: string[], options: unknown) => StatsPty;
  shell: string;
  args: string[];
  options: unknown;
  timeoutMs?: number;
}

export interface StatsCommandResult {
  error: string | null;
}

interface StatsCache {
  stats: Record<string, unknown>;
  mtimeMs: number;
}

export interface RefreshResult {
  stats: Record<string, unknown> | null;
  statsError: string | null;
}

function stripTerminal(output: string): string {
  return (
    output
      // eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- a terminal's title and link sequences start with escape and may end with bell
      .replace(/\x1b][\s\S]*?(?:\x07|\x1b\\)/g, '')
      // Ink positions words using absolute columns instead of literal spaces.
      // eslint-disable-next-line no-control-regex -- the escape character starts a terminal's control sequence
      .replace(/\x1b\[[0-?]*[ -/]*([@-~])/g, (_: string, command: string) => (/[GHf]/.test(command) ? ' ' : ''))
      // eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- the escape character starts every other sequence too
      .replace(/\x1b[^[\]].?/g, '')
  );
}

function selectedTrustOption(output: string): string | undefined {
  // The option may be numbered ("1. Yes").
  const matches = [...output.matchAll(/[❯›>](?:\s*\d+\.\s*|\s*)(Yes|No)\b/gi)];
  const last = matches.at(-1);
  return last ? present(last[1], 'trust option').toLowerCase() : undefined;
}

// Keep navigation and confirmation in separate writes. Wait for Claude to
// render the selected Yes before pressing Enter, including on older CLIs that
// already select Yes. Never confirm an unknown selection.
function createTrustPrompt(write: (key: string) => void) {
  let inputTimer: ReturnType<typeof setTimeout> | null | undefined;
  let output = '';
  let trustPrompt = false;
  let moved = false;
  let confirmed = false;

  function sendAfterRender(key: string, delay: number): void {
    inputTimer = setTimeout(() => {
      inputTimer = null;
      // Recheck in case another render changed the selection while waiting.
      const selected = selectedTrustOption(stripTerminal(output));
      if (key === '\r' ? selected !== 'yes' : selected !== 'no') return;
      if (key === '\r') confirmed = true;
      else moved = true;
      output = '';
      write(key);
    }, delay);
  }

  function answer(selected: string | undefined): void {
    if (inputTimer) return;
    if (selected === 'no' && !moved) sendAfterRender('\x1b[B', 1000);
    else if (selected === 'yes') sendAfterRender('\r', moved ? 100 : 1000);
  }

  /** Takes in what the CLI drew: its text, or null while the trust prompt is being answered. */
  function read(data: string): string | null {
    output = (output + data).slice(-65536);
    const text = stripTerminal(output);
    if (confirmed) return text;
    if (/trust[^\r\n]*folder/i.test(text)) trustPrompt = true;
    if (!trustPrompt) return text;
    answer(selectedTrustOption(text));
    return null;
  }

  return {
    read,
    stop: () => {
      clearTimeout(inputTimer ?? undefined);
    },
  };
}

export function runStatsCommand({ spawn, shell, args, options, timeoutMs = 10000 }: RunStatsCommandOptions): Promise<StatsCommandResult> {
  return new Promise((resolve) => {
    let p: StatsPty | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const subscriptions: Array<Disposable | undefined> = [];
    const trust = createTrustPrompt((key) => {
      try {
        p?.write(key);
      } catch {
        finish('Could not confirm the folder trust prompt.');
      }
    });

    function finish(error: string | null = null): void {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      trust.stop();
      for (const subscription of subscriptions) subscription?.dispose();
      try {
        p?.kill();
      } catch {
        // It has ended already: there is nothing left to stop.
      }
      resolve({ error });
    }

    try {
      p = spawn(shell, args, options);
      timeout = setTimeout(() => {
        finish('Stats refresh timed out.');
      }, timeoutMs);
      subscriptions.push(
        p.onData((data: string) => {
          if (settled) return;
          const text = trust.read(data);
          if (text !== null && /streak/i.test(text)) finish();
        }),
      );
      subscriptions.push(
        p.onExit(() => {
          finish('Claude exited before stats finished.');
        }),
      );
    } catch {
      finish('Could not start Claude to refresh stats.');
    }
  });
}

function readStatsCache(cachePath: string): StatsCache | null {
  try {
    const stats: unknown = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (!isRecord(stats)) return null;
    return { stats, mtimeMs: fs.statSync(cachePath).mtimeMs };
  } catch {
    return null;
  }
}

/** What is wrong when no cache can be read after a refresh; null for an account too new to have one. */
function missingCache(before: StatsCache | null, cachePath: string): string | null {
  // Claude writes its first cache once a whole day is over: an account
  // that is new has none yet, and that is no failure.
  return before || fs.existsSync(cachePath) ? 'Stats refresh finished without a readable cache.' : null;
}

/** Whether the last day a cache counts is yesterday or later. */
function reachesYesterday(lastDate: unknown, today: Date): boolean {
  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, a date of ten characters
  return typeof lastDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastDate) && lastDate >= yesterday.toISOString().slice(0, 10);
}

/** Whether the cache was written again, or counts a later day than it did. */
function hasAdvanced(before: StatsCache | null, after: StatsCache): boolean {
  if (!before || after.mtimeMs > before.mtimeMs) return true;
  const [latest, previous] = [after.stats.lastComputedDate, before.stats.lastComputedDate];
  return typeof latest === 'string' && typeof previous === 'string' && latest > previous;
}

/** What is wrong with the cache read after a refresh; null when it is as it should be. */
function staleCache(before: StatsCache | null, after: StatsCache, now: () => Date): string | null {
  // Claude caches completed UTC days; today's activity is computed in its
  // UI. An unchanged cache through yesterday is normal on repeat refreshes.
  const current = reachesYesterday(after.stats.lastComputedDate, now());
  return !current && !hasAdvanced(before, after) ? 'Stats cache did not advance after refreshing.' : null;
}

export async function refreshStatsCache(cachePath: string, run: () => Promise<StatsCommandResult>, now: () => Date = () => new Date()): Promise<RefreshResult> {
  const before = readStatsCache(cachePath);
  let error: string | null | undefined;
  try {
    ({ error } = await run());
  } catch {
    error = 'Could not refresh stats.';
  }
  const after = readStatsCache(cachePath);

  if (!error) error = after ? staleCache(before, after, now) : missingCache(before, cachePath);

  return { stats: after?.stats || before?.stats || null, statsError: error || null };
}
