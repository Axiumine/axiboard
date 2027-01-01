// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which old line each new line of one change comes from: what the change marks of an editor tell apart as edited or new.
//
// Shared with the desktop app and Axiboard Server: no DOM, no Node.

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

export { alignLines };
