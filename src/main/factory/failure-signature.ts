// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// failure-signature.ts: what a failure is, apart from what changes each time it comes (times, line numbers, ids, temporary folders). Two
// rounds that fail with the same signature hit the same wall: the builder is told to take another way, and a second opinion on it
// is asked for once.
import { createHash } from 'node:crypto';

const MAX_LINES = 20;
const TAIL_LINES = 10;
const SIGNATURE_CHARS = 16;

/** A line that says what went wrong. */
const TELLING = /error|fail|expected|assert|exception|not ok|cannot|denied|✗|✖|✕/i;
// eslint-disable-next-line no-control-regex -- the colours of a terminal start with the escape character
const COLOURS = /\u001b\[[\d;]*m/g;

/** A line without what changes from a run to the next: colours, folders, ids and numbers. */
function plainLine(line: string): string {
  return line
    .replace(COLOURS, '')
    .split(' ')
    .map((word) => word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1))
    .join(' ')
    .replace(/\b[\da-f]{7,}\b/gi, '#')
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** The signature of a failure's text: its telling lines, or its last ones when none tells. */
function failureSignature(text: string): string {
  const lines = text.split('\n').map(plainLine).filter(Boolean);
  const telling = [...new Set(lines.filter((line) => TELLING.test(line)))].slice(0, MAX_LINES);
  telling.sort((a, b) => a.localeCompare(b, 'en'));
  const kept = telling.length > 0 ? telling : lines.slice(-TAIL_LINES);
  return createHash('sha256').update(kept.join('\n')).digest('hex').slice(0, SIGNATURE_CHARS);
}

/** The failure of this round beside the one of the round before: how many rounds in a row it came. */
function sameAgain(before: { signature: string; times: number } | undefined, signature: string): { signature: string; times: number } {
  return { signature, times: before?.signature === signature ? before.times + 1 : 1 };
}

export { failureSignature, sameAgain };
