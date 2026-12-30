// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a comparison is made of, told from what it is given alone: the ticked commits in order, the steps between them
// and the table of their files (a leaf module: compare.ts re-exports it).

export const GG_UNCOMMITTED_HASH = '#uncommitted';

/** A row of the History (what the ticked hashes are looked up in). */
export interface CompareHistoryRow {
  hash: string;
  shortHash?: string;
  kind?: string;
  stashIndex?: number | null | undefined;
  stashRef?: string;
  subject?: string;
}

export interface CompareStep {
  from: string;
  to: string;
}

/** A file as the desktop reports it in one step. */
export interface CompareFile {
  path: string;
  oldPath?: string;
  status?: string;
  insertions?: number;
  deletions?: number;
  [key: string]: unknown;
}

export interface MatrixRow {
  path: string;
  cells: (CompareFile | null)[];
}

/** The ticked commits still loaded, from the oldest to the newest: the rows
 * run from the newest, so the oldest has the highest index. Uncommitted
 * Changes is the first row, so it always comes last. */
export function gitGraphCompareOrder(rows: readonly CompareHistoryRow[] | null | undefined, hashes: Iterable<string> | null | undefined): string[] {
  const index = new Map((rows || []).map((row, i) => [row.hash, i] as const));
  return [...new Set(hashes || [])].filter((hash) => index.has(hash)).sort((a, b) => Number(index.get(b)) - Number(index.get(a)));
}

/** Each commit with the next one: [A, B, C] → A→B, B→C. */
export function gitGraphCompareSteps(ordered: readonly string[] | null | undefined): CompareStep[] {
  const steps: CompareStep[] = [];
  let from: string | undefined;
  for (const to of ordered || []) {
    if (from !== undefined) steps.push({ from, to });
    from = to;
  }
  return steps;
}

/** What the desktop is asked for a step: the working tree is `null`. */
export function gitGraphCompareStepArgs(step: CompareStep): [string, string | null] {
  return [step.from, step.to === GG_UNCOMMITTED_HASH ? null : step.to];
}

/** Every file changed in at least one step, by path, with what it was in each step (null: unchanged there). */
export function gitGraphCompareMatrix(stepFiles: readonly (readonly CompareFile[] | null)[] | null | undefined): MatrixRow[] {
  const byPath = new Map<string, (CompareFile | null)[]>();
  const perStep = stepFiles || [];
  perStep.forEach((files, step) => {
    for (const file of files || []) {
      const cells = byPath.get(file.path) || new Array<CompareFile | null>(perStep.length).fill(null);
      byPath.set(file.path, cells);
      cells[step] = file;
    }
  });
  return [...byPath].sort(([a], [b]) => a.localeCompare(b)).map(([path, cells]) => ({ path, cells }));
}
