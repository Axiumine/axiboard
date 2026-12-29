// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Comparing 2 to 4 commits of the Git Graph, step by step: A→B, B→C, C→D. The desktop answers one pair at a time
// (get-git-graph-compare-detail), so each step is asked and the answers are laid out as a table of files × steps.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { UNCOMMITTED_HASH } from './git-history';
import { isList } from './is-record';
import { textOf } from './text-of';

/** Never more than this many commits: 3 steps. */
const COMPARE_MAX = 4;

type CompareStep = { from: string; to: string };
/** A list or a set. Iterable<string> alone holds an `any`, for what its iterator returns and takes. */
type Hashes = Iterable<string, unknown, unknown>;
type CompareRow = { kind: 'commit' | 'stash' | 'uncommitted'; shortHash: string; stashIndex?: number | null };

/**
 * The selected commits, oldest first. The history is newest first (the Uncommitted Changes row on top), so the oldest
 * has the highest index. A hash that is not in the history any more is dropped.
 */
function compareOrder(history: readonly { hash: string }[], hashes: Hashes): string[] {
  const wanted = new Set(hashes);
  return history
    .filter((row) => wanted.has(row.hash))
    .map((row) => row.hash)
    .reverse();
}

/** Consecutive pairs of the ordered commits. */
function compareSteps(ordered: readonly string[]): CompareStep[] {
  const steps: CompareStep[] = [];
  let from: string | undefined;
  for (const to of ordered) {
    if (from !== undefined) steps.push({ from, to });
    from = to;
  }
  return steps;
}

/** What the desktop is asked for: the working tree is `null`, not a hash. Only a `to` can be it. */
function compareTarget(hash: string): string | null {
  return hash === UNCOMMITTED_HASH ? null : hash;
}

/** The short name of a history row in the headers of the comparison. */
function compareLabel(row: CompareRow): string {
  if (row.kind === 'uncommitted') return 'Uncommitted';
  if (row.kind === 'stash' && row.stashIndex != null) return `stash@{${row.stashIndex}}`;
  return row.shortHash;
}

type MatrixRow<F> = { path: string; cells: (F | null)[] };

/**
 * Every path any step touched, sorted, with that step's entry for it, or null where the file did not change in the
 * step. A renamed file is listed under its new path, which is the one the desktop sends.
 */
function compareMatrix<F extends { path: string }>(stepFiles: readonly (readonly F[])[]): MatrixRow<F>[] {
  const byPath = new Map<string, (F | null)[]>();
  stepFiles.forEach((files, step) => {
    for (const file of files) {
      const cells = byPath.get(file.path) ?? stepFiles.map((): F | null => null);
      cells[step] = file;
      byPath.set(file.path, cells);
    }
  });
  return [...byPath.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([path, cells]) => ({ path, cells }));
}

type ComparedRow = CompareRow & { hash: string; subject: string };

/** What the compare screen is opened with, from the ordered hashes: lists, so each is one param. */
function compareParams(rows: readonly ComparedRow[], ordered: readonly string[]): { hashes: string; labels: string; subjects: string } {
  const byHash = new Map(rows.map((row) => [row.hash, row]));
  const picked = ordered.map((hash) => byHash.get(hash)).filter((row): row is ComparedRow => !!row);
  return {
    hashes: picked.map((row) => row.hash).join(','),
    labels: picked.map(compareLabel).join(','),
    // Subjects hold commas: a JSON array, not a joined string.
    subjects: JSON.stringify(picked.map((row) => row.subject)),
  };
}

/** The subjects param back into a list; anything that is not a JSON array of strings reads as no subjects. */
function parseSubjects(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return isList(parsed) ? parsed.map((item) => (typeof item === 'string' ? item : '')) : [];
  } catch {
    return [];
  }
}

/** The commit "Compare with" starts from, as on the desktop: the open row, else the only ticked one. */
function compareBase(open: string | null, ticked: Hashes): string | null {
  if (open) return open;
  const all = [...ticked];
  return all.length === 1 ? textOf(all[0]) : null;
}

export type { CompareStep, MatrixRow };

export { COMPARE_MAX, compareOrder, compareSteps, compareTarget, compareLabel, compareMatrix, compareParams, parseSubjects, compareBase };
