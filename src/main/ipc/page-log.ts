// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's own errors in the app's log: a view that failed to draw, a script
// error or a rejected promise nobody caught, a start step that threw. The page
// sends them with no answer awaited; a page that loops on an error must not fill
// the log or the disk, so each entry is cut to a size and only so many are kept
// in a time (the number left out is said once the time is over).

import type { IpcMainLike } from './handler-types';

export interface PageLogDeps {
  log: { warn(...args: unknown[]): void; error(...args: unknown[]): void };
  /** The clock in ms (a test replaces it). */
  now?: () => number;
}

/** What the page says the entry is about: anything else is logged as a script error. */
const KINDS = new Set(['render', 'script', 'promise', 'step']);
const MAX_MESSAGE = 1000;
const MAX_STACK = 4000;
const MAX_WHERE = 200;
/** At most this many entries in each window of time. */
const MAX_PER_WINDOW = 20;
const WINDOW_MS = 60_000;

/** The text of a field, cut to `max` characters; anything that is not text is empty. */
const clip = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '');

/** The log line of an entry: its kind, where it came from, its message, then its stack. */
function lineOf(entry: Record<string, unknown>): string {
  const kind = typeof entry.kind === 'string' && KINDS.has(entry.kind) ? entry.kind : 'script';
  const where = clip(entry.where, MAX_WHERE);
  const place = where ? ` (${where})` : '';
  const stack = clip(entry.stack, MAX_STACK);
  const trace = stack ? `\n${stack}` : '';
  return `[page] ${kind}${place}: ${clip(entry.message, MAX_MESSAGE) || 'no message'}${trace}`;
}

export function register(ipcMain: IpcMainLike, get: () => PageLogDeps): void {
  let windowStart = 0;
  let kept = 0;
  let left = 0;

  /** Whether one more entry fits in this window of time; the first of a new window says how many the last one left out. */
  function admit(at: number, log: PageLogDeps['log']): boolean {
    if (at - windowStart >= WINDOW_MS) {
      if (left) log.warn(`[page] ${left} more errors from the page were left out`);
      windowStart = at;
      kept = 0;
      left = 0;
    }
    if (kept < MAX_PER_WINDOW) {
      kept++;
      return true;
    }
    left++;
    return false;
  }

  ipcMain.on('page-error', (_event: unknown, entry: unknown) => {
    if (!entry || typeof entry !== 'object') return;
    const { log, now = Date.now } = get();
    if (admit(now(), log)) log.error(lineOf(entry as Record<string, unknown>));
  });
}
