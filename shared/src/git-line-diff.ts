// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Two versions of a file as a unified diff (the computer sends a commit's file as both), by the shortest edit script.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { DiffLine } from './git-tree';
import { textOf } from './text-of';

type Op = { type: ' ' | '-' | '+'; text: string };

const toLines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

/** The furthest x on each diagonal, kept per step of the search. */
type Search = { a: string[]; b: string[]; v: Int32Array; offset: number };

const at = (list: Int32Array, index: number): number => Number(list.at(index));

/** One step along diagonal k: down or right, then as far as the lines are equal. Whether it reached the end. */
function advance({ a, b, v, offset }: Search, d: number, k: number): boolean {
  const down = k === -d || (k !== d && at(v, offset + k - 1) < at(v, offset + k + 1));
  let x = down ? at(v, offset + k + 1) : at(v, offset + k - 1) + 1;
  let y = x - k;
  while (x < a.length && y < b.length && a[x] === b[y]) {
    x++;
    y++;
  }
  v[offset + k] = x;
  return x >= a.length && y >= b.length;
}

/** The shortest edit script (Myers) from the lines `a` to the lines `b`, or null past maxEdits. */
function editScript(a: string[], b: string[], maxEdits: number): Op[] | null {
  const offset = maxEdits + 1;
  const search: Search = { a, b, v: new Int32Array(2 * offset + 1), offset };
  const trace: Int32Array[] = [];
  for (let d = 0; d <= maxEdits; d++) {
    trace.push(search.v.slice(offset - d - 1, offset + d + 2));
    for (let k = -d; k <= d; k += 2) {
      if (advance(search, d, k)) return backtrack(search, trace);
    }
  }
  return null;
}

type Walk = { a: string[]; b: string[]; ops: Op[]; x: number; y: number };

/** The equal lines back to (toX, toY). */
function keep(walk: Walk, toX: number, toY: number): void {
  while (walk.x > toX && walk.y > toY) {
    walk.ops.push({ type: ' ', text: textOf(walk.a.at(--walk.x)) });
    walk.y--;
  }
}

/** The path back from the end: `trace` holds the search as it was before each step, the last one reached. */
function backtrack({ a, b }: Search, trace: Int32Array[]): Op[] {
  const walk: Walk = { a, b, ops: [], x: a.length, y: b.length };
  for (const [d, saved] of [...trace.entries()].reverse()) {
    if (d === 0) break;
    const seen = (k: number): number => at(saved, k + d + 1);
    const k = walk.x - walk.y;
    const prevK = k === -d || (k !== d && seen(k - 1) < seen(k + 1)) ? k + 1 : k - 1;
    const prevX = seen(prevK);
    keep(walk, prevX, prevX - prevK);
    if (walk.x === prevX) walk.ops.push({ type: '+', text: textOf(b.at(--walk.y)) });
    else walk.ops.push({ type: '-', text: textOf(a.at(--walk.x)) });
  }
  keep(walk, 0, 0);
  return walk.ops.reverse();
}

/** A file added or deleted whole has nothing to compare, however long. */
function opsOf(a: string[], b: string[], maxEdits: number): Op[] | null {
  if (!a.length) return b.map((text): Op => ({ type: '+', text }));
  if (!b.length) return a.map((text): Op => ({ type: '-', text }));
  return editScript(a, b, maxEdits);
}

/** Line numbers before each op, in the old and the new file. */
function positions(ops: readonly Op[]): { old: number[]; now: number[] } {
  const old: number[] = [];
  const now: number[] = [];
  let oldLine = 0;
  let newLine = 0;
  for (const op of ops) {
    old.push(oldLine);
    now.push(newLine);
    if (op.type !== '+') oldLine++;
    if (op.type !== '-') newLine++;
  }
  return { old, now };
}

/** The ops of each hunk: the changes, `context` lines around them, changes close together in one. */
function hunkRanges(ops: readonly Op[], context: number): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  ops.forEach((op, i) => {
    if (op.type === ' ') return;
    const last = ranges.at(-1);
    const end = Math.min(ops.length - 1, i + context);
    if (last && i - last.end - 1 <= context) last.end = end;
    else ranges.push({ start: Math.max(0, i - context), end });
  });
  return ranges;
}

const KINDS: Readonly<Record<Op['type'], DiffLine['kind']>> = { '+': 'add', '-': 'del', ' ': 'context' };

/** An empty side names the line before it, as git does. */
const startOf = (before: number, count: number): number => (count ? before + 1 : before);

function hunkLines(ops: readonly Op[], range: { start: number; end: number }, numbers: { old: number[]; now: number[] }): DiffLine[] {
  const hunk = ops.slice(range.start, range.end + 1);
  const oldCount = hunk.filter((op) => op.type !== '+').length;
  const newCount = hunk.filter((op) => op.type !== '-').length;
  const header = `@@ -${startOf(Number(numbers.old.at(range.start)), oldCount)},${oldCount} +${startOf(Number(numbers.now.at(range.start)), newCount)},${newCount} @@`;
  return [{ kind: 'hunk', text: header }, ...hunk.map((op): DiffLine => ({ kind: KINDS[op.type], text: `${op.type}${op.text}` }))];
}

/** Two versions of a file as a unified diff, `context` lines around each change. */
function lineDiff(before: string, after: string, context = 3, maxEdits = 1500): DiffLine[] {
  const ops = opsOf(toLines(before), toLines(after), maxEdits);
  if (!ops) return [{ kind: 'meta', text: 'Too many changes to show here.' }];
  const numbers = positions(ops);
  return hunkRanges(ops, context).flatMap((range) => hunkLines(ops, range, numbers));
}

export { lineDiff, editScript };
