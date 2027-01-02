// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lines discarded from a working file: only the picked ones change. git apply would write the whole file anew through
// its conversions (line ends, filters) and change bytes nobody chose. The file and the diff are read a byte a character.

import type { DiffHunk, DiffLine } from '../../shared/src/git-diff-model';

/** What stands in the file where a hunk's lines do, with the picked changes undone. */
interface Undone {
  readonly from: number;
  readonly count: number;
  readonly put: readonly string[];
}

const body = (line: string): string => (line.endsWith('\n') ? line.slice(0, -1) : line);

/** Whether the file's line is the diff's: as it is, or with the carriage return git took out of what it showed. */
const isLine = (line: string, { text }: DiffLine): boolean => body(line) === text || body(line) === `${text}\r`;

/** The end for a line that is no longer the last: that of the line before it, or the file's. */
const endAfter = (before: string): string => (before.includes('\r\n') ? '\r\n' : '\n');

/** A line the diff took away, with its end; `converted`: git showed this file's lines without their carriage returns. */
function restored(text: string, { converted, bare }: { converted: boolean; bare: boolean }): string {
  // The line the note of a missing newline follows has no end of its own.
  if (bare) return text;
  return converted && !text.endsWith('\r') ? `${text}\r\n` : `${text}\n`;
}

/** What stands where the hunk's lines do (`there`): the file's own that stay, and the ones put back. */
function putBack(hunk: DiffHunk, there: readonly string[], { chosen, converted }: { chosen: ReadonlySet<number>; converted: boolean }): string[] {
  const put: string[] = [];
  let at = 0;
  for (const [index, line] of hunk.lines.entries()) {
    if (line.kind === 'remove') {
      if (chosen.has(line.index)) put.push(restored(line.text, { converted, bare: hunk.lines[index + 1]?.kind === 'eof' }));
    } else if (line.kind !== 'eof') {
      // A context line stays, and an added one that was not picked.
      if (!chosen.has(line.index)) put.push(String(there[at]));
      at += 1;
    }
  }
  return put;
}

/** Null when the file does not hold the lines the hunk says it has: a filter or another encoding stands between. */
function undone(lines: readonly string[], hunk: DiffHunk, chosen: ReadonlySet<number>): Undone | null {
  const shown = hunk.lines.filter((line) => line.kind === 'context' || line.kind === 'add');
  const from = hunk.newCount ? hunk.newStart - 1 : hunk.newStart;
  const there = lines.slice(from, from + shown.length);
  if (there.length !== shown.length || !shown.every((line, at) => isLine(String(there[at]), line))) return null;
  const converted = shown.some((line, at) => !line.text.endsWith('\r') && body(String(there[at])).endsWith('\r'));
  return { from, count: shown.length, put: putBack(hunk, there, { chosen, converted }) };
}

/**
 * Why the lines were not taken out, by what `git check-attr filter` says of the file. A filter of the repository changes
 * the file: a discard of the whole file would lose what the filter takes away, so it is not advised there.
 */
export function notTakenOut(attribute: string): string {
  const filter = String(attribute.split('\0')[2]);
  if (['unspecified', 'unset', 'set'].includes(filter)) return 'Could not discard these lines: the file does not hold them as the diff shows them. Discard the whole file instead.';
  return `Could not discard these lines: a filter of the repository (“${filter}”) changes this file, so it does not hold them as the diff shows them. Change them in an editor.`;
}

/** `file` without what the picked lines of `hunks` did to it; null when it does not hold their lines. */
export function withoutLines(file: string, hunks: readonly DiffHunk[], chosen: ReadonlySet<number>): string | null {
  // Each line with its end.
  let lines = file === '' ? [] : file.split(/(?<=\n)/);
  // From the last hunk: the places of the ones before it stay.
  for (const hunk of hunks.toReversed()) {
    if (!hunk.lines.some((line) => chosen.has(line.index))) continue;
    const change = undone(lines, hunk, chosen);
    if (!change) return null;
    lines = [...lines.slice(0, change.from), ...change.put, ...lines.slice(change.from + change.count)];
  }
  const last = lines.length - 1;
  return lines.map((line, at) => (at < last && !line.endsWith('\n') ? `${line}${endAfter(lines[at - 1] ?? file)}` : line)).join('');
}
