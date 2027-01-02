// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What changed in a file, line by line, for the marks beside the line numbers: a line that is new or edited, and where lines
// were removed. Of the editor's texts and changes it asks only what is named here.
//
// Shared with the phone app: no DOM, no Node, no CodeMirror.

type LineKind = 'added' | 'changed';

/** What a line is marked as: new or edited, and whether lines were removed just above or below it. */
interface LineMark {
  kind: LineKind | null;
  deletedAbove: boolean;
  deletedBelow: boolean;
}

/** A text by its lines, as the editor holds it. */
interface Lines {
  readonly length: number;
  readonly lines: number;
  lineAt(at: number): { number: number };
  line(n: number): { text: string };
}

/** A change between two texts, by its place in each. */
interface Change {
  readonly fromA: number;
  readonly toA: number;
  readonly fromB: number;
  readonly toB: number;
}

// Above this many (old lines × new lines) in one change, lines are paired in order.
const MAX_ALIGN_CELLS = 40000;

/** How alike two different lines are, 0 to 1: the share of their common start and end. */
function similarity(a: string, b: string): number {
  const x = a.trim();
  const y = b.trim();
  const longest = Math.max(x.length, y.length);
  if (!longest) return 1;
  const shortest = Math.min(x.length, y.length);
  let start = 0;
  while (start < shortest && x[start] === y[start]) start++;
  let end = 0;
  while (end < shortest - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  return (start + end) / longest;
}

/**
 * The old lines of a change set against its new ones, in order: for each new
 * line the old line it comes from, or -1 for a new one. Equal lines are kept
 * together first, then the most alike.
 */
function alignLines(before: readonly string[], after: readonly string[]): number[] {
  const n = before.length;
  const m = after.length;
  const pairs = new Array<number>(m).fill(-1);
  if (n * m > MAX_ALIGN_CELLS) {
    for (let j = 0; j < Math.min(n, m); j++) pairs[j] = j;
    return pairs;
  }
  const score = (i: number, j: number): number => (before[i] === after[j] ? 10 : 1 + similarity(String(before[i]), String(after[j])));
  // The table of n + 1 rows of m + 1 cells, row after row.
  const table = new Float64Array((n + 1) * (m + 1));
  const cell = (i: number, j: number): number => i * (m + 1) + j;
  const best = (i: number, j: number): number => Number(table[cell(i, j)]);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[cell(i, j)] = Math.max(best(i + 1, j), best(i, j + 1), score(i, j) + best(i + 1, j + 1));
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (best(i, j) === score(i, j) + best(i + 1, j + 1)) pairs[j++] = i++;
    // On a tie the new line is the added one, so the old line pairs further down.
    else if (best(i, j) === best(i, j + 1)) j++;
    else i++;
  }
  return pairs;
}

/** The lines of `doc` a chunk covers on one side ([from, to), empty when from is to). */
function chunkLines(doc: Lines, from: number, to: number): { first: number; lines: string[] } {
  if (from >= to) return { first: from > doc.length ? doc.lines + 1 : doc.lineAt(from).number, lines: [] };
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(Math.min(to - 1, doc.length)).number;
  const lines: string[] = [];
  for (let n = first; n <= last; n++) lines.push(doc.line(n).text);
  return { first, lines };
}

/** The mark of line `line`, made the first time it is asked for. */
function markOf(marks: Map<number, LineMark>, line: number): LineMark {
  let value = marks.get(line);
  if (!value) {
    value = { kind: null, deletedAbove: false, deletedBelow: false };
    marks.set(line, value);
  }
  return value;
}

/** Marks that lines were removed before line `line`; past the last line, below it. */
function markRemoval(marks: Map<number, LineMark>, doc: Lines, line: number): void {
  if (line > doc.lines) markOf(marks, doc.lines).deletedBelow = true;
  else markOf(marks, line).deletedAbove = true;
}

/** What a walk through a change finds, each by the place of a new line among them. */
interface ChangeWalk {
  added(j: number): void;
  changed(j: number): void;
  /** Lines were taken out just before it; one past the last for those after it. */
  removed(j: number): void;
}

/** Goes through the new lines of a change against its old ones. */
function walkChange(before: readonly string[], after: readonly string[], found: ChangeWalk): void {
  let next = 0; // the first old line not yet accounted for
  // One pair for each new line.
  for (const [j, i] of alignLines(before, after).entries()) {
    if (i < 0) {
      found.added(j);
      continue;
    }
    if (i > next) found.removed(j);
    next = i + 1;
    if (before[i] !== after[j]) found.changed(j);
  }
  if (next < before.length) found.removed(after.length);
}

/** The marks of one change: its new lines against its old ones. */
function markChunk(marks: Map<number, LineMark>, base: Lines, doc: Lines, chunk: Change): void {
  const before = chunkLines(base, chunk.fromA, chunk.toA).lines;
  const { first, lines: after } = chunkLines(doc, chunk.fromB, chunk.toB);
  walkChange(before, after, {
    added: (j) => {
      markOf(marks, first + j).kind = 'added';
    },
    changed: (j) => {
      markOf(marks, first + j).kind = 'changed';
    },
    removed: (j) => markRemoval(marks, doc, first + j),
  });
}

/**
 * The marks of `doc` against `base`, by line number: { kind: 'added' |
 * 'changed' | null, deletedAbove, deletedBelow }.
 */
function lineMarks(base: Lines, doc: Lines, chunks: readonly Change[]): Map<number, LineMark> {
  const marks = new Map<number, LineMark>();
  // An empty file has one empty line that is not a line of it: all is new.
  if (!base.length) {
    if (doc.length) for (let n = 1; n <= doc.lines; n++) markOf(marks, n).kind = 'added';
    return marks;
  }
  for (const chunk of chunks) markChunk(marks, base, doc, chunk);
  return marks;
}

/** The lines `first` to `last` as one: their kind ('changed' wins), and whether lines were removed above them, or inside or below them. */
function blockMark(marks: Map<number, LineMark>, first: number, last: number): LineMark {
  let kind: LineKind | null = null;
  let deletedBelow = false;
  for (let n = first; n <= last; n++) {
    const mark = marks.get(n);
    if (!mark) continue;
    if (mark.kind && kind !== 'changed') kind = mark.kind;
    if (mark.deletedBelow || (n > first && mark.deletedAbove)) deletedBelow = true;
  }
  return { kind, deletedAbove: !!marks.get(first)?.deletedAbove, deletedBelow };
}

/** The rounded ends of the bar of `block`, the lines `first` to `last`: whether it begins there and whether it ends there. */
function barEnds(marks: Map<number, LineMark>, first: number, last: number, { kind, deletedAbove, deletedBelow }: LineMark): { start: boolean; end: boolean } {
  if (!kind) return { start: false, end: false };
  const next = marks.get(last + 1);
  return {
    start: deletedAbove || marks.get(first - 1)?.kind !== kind,
    end: deletedBelow || !!next?.deletedAbove || next?.kind !== kind,
  };
}

export { alignLines, barEnds, blockMark, chunkLines, lineMarks, walkChange };
export type { LineKind, LineMark };
