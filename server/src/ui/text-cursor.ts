// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Places of the caret in a text, by positions in the string: where Home and End lead, and where the caret stays when the
// text is changed from outside.

interface Edge {
  /** End, not Home. */
  readonly end: boolean;
  /** Of the whole text, as with Ctrl. */
  readonly whole: boolean;
  /** Home goes to the first character of the line that is not a space first, as the desktop's editor does. */
  readonly smart: boolean;
}

/** Where Home or End leads from `at`: Home again, on that first character, goes on to the start of the line. */
export function edgeOf(text: string, at: number, { end, whole, smart }: Edge): number {
  if (whole) return end ? text.length : 0;
  const start = text.slice(0, at).lastIndexOf('\n') + 1;
  const found = text.indexOf('\n', at);
  const stop = found < 0 ? text.length : found;
  if (end) return stop;
  if (!smart) return start;
  const line = text.slice(start, stop);
  const first = start + line.length - line.trimStart().length;
  return at === first ? start : first;
}

/**
 * Where the caret at `at` of `was` is in `now`: at the same place of the text. What came at the caret or after it leaves
 * it where it is; what came before moves it along. A text filled from nothing is written after.
 */
export function keptCursor(was: string, now: string, at: number): number {
  if (!was) return now.length;
  const most = Math.min(was.length, now.length);
  let head = 0;
  while (head < most && was[head] === now[head]) head += 1;
  if (at <= head) return at;
  let tail = 0;
  while (tail < most - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  if (at >= was.length - tail) return at + now.length - was.length;
  return Math.min(at, now.length - tail);
}
