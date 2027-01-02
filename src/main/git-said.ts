// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a git said on its two outputs, in the order it came: a hook may write to either, and what a pre-push hook writes
// to standard output stays there. Of one that failed, the end says why.

/** As much of the end as is kept, and how many lines of it an error says. */
const KEPT_CHARS = 16_000;
const ERROR_LINES = 10;

export type Output = 'stdout' | 'stderr';

type Hear = (from: Output, chunk: Buffer | string) => void;

/** Hands `add` the pieces of both outputs as they come: a line one left open is closed before the other speaks. */
export function inOrder(add: (text: string) => void): Hear {
  let open: Output | null = null;
  return (from, chunk) => {
    const text = String(chunk);
    if (!text) return;
    if (open && open !== from) add('\n');
    add(text);
    open = text.endsWith('\n') || text.endsWith('\r') ? null : from;
  };
}

/** The last lines of a text, the empty ones left out. */
export function lastLines(text: string): string {
  return text
    .trim()
    .split(/\r\n|\r|\n/)
    .filter(Boolean)
    .slice(-ERROR_LINES)
    .join('\n');
}

/** Keeps the end of both outputs of a run; `lines` are its last ones, '' with nothing said. */
export function bothOutputs(): { add: Hear; lines: () => string } {
  let end = '';
  const add = inOrder((text) => {
    end = (end + text).slice(-KEPT_CHARS);
  });
  return { add, lines: () => lastLines(end) };
}

/** Tells `sink` each line of one output, those a meter ends with `\r` too; `end` tells the one no new line closed. */
export function linesTold(sink: ((line: string) => void) | undefined): { hear: (chunk: Buffer | string) => void; end: () => void } {
  let rest = '';
  const tell = (line: string): void => {
    const trimmed = line.trim();
    if (trimmed) sink?.(trimmed);
  };
  return {
    hear: (chunk) => {
      if (!sink) return;
      const parts = (rest + String(chunk)).split(/\r\n|\r|\n/);
      rest = parts.pop() || '';
      parts.forEach(tell);
    },
    end: () => {
      tell(rest);
      rest = '';
    },
  };
}
