// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's own errors in the app's log: a view that failed to draw, a script
// error or a rejected promise nobody caught, a start step that threw. The page
// sends them with no answer awaited; a page that loops on an error must not fill
// the log or the disk, so each entry is cut to a size and only so many are kept
// in a time (the number left out is said once the time is over). A message can
// quote a piece of a file or of a chat (the message of a JSON.parse error does),
// so of an error the log keeps its name, the first line of its message, cut,
// without the source a JSON error quotes, and the calls of its stack, nothing else.

import type { IpcMainLike } from './handler-types';
import { fieldsIn } from '../../common/unknown-values';

export interface PageLogDeps {
  log: { warn(...args: unknown[]): void; error(...args: unknown[]): void };
  /** The clock in ms, one that only goes forward (a test replaces it). */
  now?: () => number;
}

/** What the page says the entry is about: anything else is logged as a script error. */
const KINDS = new Set(['render', 'script', 'promise', 'step']);
/** The most of a field that is read at all: an entry comes from a page. */
const MAX_READ = 8000;
const MAX_MESSAGE = 200;
const MAX_STACK = 4000;
const MAX_WHERE = 200;
/** At most this many entries in each window of time. */
const MAX_PER_WINDOW = 20;
const WINDOW_MS = 60_000;

/** Where V8 ends the text of a JSON error that quotes what it could not parse: a piece of a file or of a chat. */
const JSON_SOURCE_END = ' is not valid JSON';
/** V8 indents each line of a stack that is a call by four spaces. */
const FRAME = /^ {4}at \S/;
/** The name of an error is where its stack begins, as in "TypeError: message". */
const ERROR_NAME = /^[A-Za-z_$][\w$.]*(?=:|$)/;

/** The text of a field, read up to `MAX_READ` characters; anything that is not text is empty. */
const read = (value: unknown): string => (typeof value === 'string' ? value.slice(0, MAX_READ) : '');

/** The first line of a text. */
const firstLine = (text: string): string => text.slice(0, text.search(/[\r\n]|$/));

/** The text without what V8 quotes of a JSON text it could not parse (everything between the first quote and its end): that is not for the log. */
function withoutJsonSource(text: string): string {
  const start = text.indexOf('"');
  const end = text.lastIndexOf(JSON_SOURCE_END);
  if (start === -1 || end < start) return text;
  return `${text.slice(0, start).replace(/\.\.\.$/, '')}<source left out>${text.slice(end)}`;
}

/** The lines of a stack that are calls: its first lines are the error's message, which can hold what the log does not keep. */
function framesOf(stack: string): string {
  return withoutJsonSource(stack)
    .split('\n')
    .filter((line) => FRAME.test(line))
    .join('\n')
    .slice(0, MAX_STACK);
}

/** The log line of an entry: its kind, where it came from, the error's name and the first line of its message, then the calls of its stack. */
function lineOf(entry: Record<string, unknown>): string {
  const kind = typeof entry.kind === 'string' && KINDS.has(entry.kind) ? entry.kind : 'script';
  const where = firstLine(read(entry.where)).slice(0, MAX_WHERE);
  const place = where ? ` (${where})` : '';
  const stack = read(entry.stack);
  const name = ERROR_NAME.exec(firstLine(stack))?.[0];
  const message = firstLine(withoutJsonSource(read(entry.message))).slice(0, MAX_MESSAGE) || 'no message';
  const frames = framesOf(stack);
  const head = name ? `${name}: ${message}` : message;
  const calls = frames ? `\n${frames}` : '';
  return `[page] ${kind}${place}: ${head}${calls}`;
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
    const { log, now = () => performance.now() } = get();
    if (admit(now(), log)) log.error(lineOf(fieldsIn(entry)));
  });
}
