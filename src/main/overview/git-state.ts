// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is not committed in a folder under git, with its lines, and where its branch is against the upstream. The changed
// files are all counted, and only the first of them go to the apps. The lines are a second command, only where something
// changed: when it is slow or fails, the files are given without them.
import fs from 'node:fs';
import path from 'node:path';
import type { ChangedFile, ChangeSide, GitState } from '../../../shared/src/overview/sources-git';
import type { PorcelainChange } from '../git-parse';
import { untrackedLineCounts } from '../git-untracked-stats';
import { checkoutOf } from '../other-checkouts';
import { readCheckout, readGit, type CheckoutStatus, type Within } from './git-read';

/** The changed files the apps get: more than a widget has room for. */
const FILES_SENT = 60;
const LINES_MS = 5000;
const LINES_ROOM = 16 * 1024 * 1024;
/** What git-untracked-stats.ts counts the lines of: with more new files than this, of none. */
const NEW_FILES_COUNTED = 1000;

/** Null for a binary file. */
interface Lines {
  added: number | null;
  removed: number | null;
}

/** `git diff --numstat -z`: a rename has its two paths in the two records that follow. */
export function parseNumstat(text: string): Map<string, Lines> {
  const lines = new Map<string, Lines>();
  const records = text.split('\0').values();
  const numberOf = (part: string | undefined): number | null => (part && /^\d+$/.test(part) ? Number(part) : null);
  for (const record of records) {
    const [added, removed, ...name] = record.split('\t');
    if (!name.length) continue;
    let file = name.join('\t');
    if (!file) {
      records.next();
      file = records.next().value ?? '';
    }
    lines.set(file, { added: numberOf(added), removed: numberOf(removed) });
  }
  return lines;
}

/** The lines of every changed file; null when they were not counted. */
async function linesOf(top: string, { head, changes }: CheckoutStatus, within: Within): Promise<Map<string, Lines> | null> {
  const isNew = ({ status }: PorcelainChange): boolean => status === 'untracked';
  const untracked = changes.filter(isNew).map(({ path: file }) => file);
  if (untracked.length > NEW_FILES_COUNTED) return null;
  // Before the first commit only what is staged is there to count.
  const from = head === null ? '--cached' : 'HEAD';
  try {
    const lines = changes.every(isNew) ? new Map<string, Lines>() : parseNumstat(await within(() => readGit(top, ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', '--numstat', '-z', from], { maxBuffer: LINES_ROOM, readTimeoutMs: LINES_MS })));
    const counted = await within(() => untrackedLineCounts(top, untracked));
    // None of several: they are too large to count, more than they are all binary.
    if (untracked.length > 1 && !counted.size) return null;
    for (const [file, added] of counted) lines.set(file, { added, removed: 0 });
    return lines;
  } catch {
    return null;
  }
}

/** The list of the Changes view a file is in; one with changes in both is where there is still something to do. */
export function sideOf({ status, staged, worktreeStatus }: PorcelainChange): ChangeSide {
  if (status === 'conflicted') return 'merge';
  return staged && worktreeStatus === ' ' ? 'staged' : 'unstaged';
}

const fileOf = (change: PorcelainChange, lines: Map<string, Lines> | null): ChangedFile => ({
  path: change.path,
  oldPath: change.oldPath,
  code: change.code,
  kind: change.status,
  side: sideOf(change),
  ...(lines?.get(change.path) ?? { added: null, removed: null }),
});

function sumOf(lines: Map<string, Lines> | null): Lines {
  if (!lines) return { added: null, removed: null };
  const all = [...lines.values()];
  return { added: all.reduce((sum, { added }) => sum + (added ?? 0), 0), removed: all.reduce((sum, { removed }) => sum + (removed ?? 0), 0) };
}

async function timeOf(file: string): Promise<number | null> {
  try {
    return (await fs.promises.stat(file)).mtimeMs;
  } catch {
    return null;
  }
}

/** When the repository was fetched last, from any of its worktrees: each has its own note of it, and they share what came. */
async function fetchedAt(top: string): Promise<number | null> {
  const common = checkoutOf(top)?.common;
  if (common === undefined) return null;
  const linked = path.join(common, 'worktrees');
  const names = await fs.promises.readdir(linked).catch(() => [] as string[]);
  const times = await Promise.all([common, ...names.map((name) => path.join(linked, name))].map((dir) => timeOf(path.join(dir, 'FETCH_HEAD'))));
  const known = times.filter((time) => time !== null);
  return known.length ? Math.max(...known) : null;
}

/** `top` is the folder of the checkout, which the paths of git start from. */
export async function readGitState(top: string, within: Within): Promise<GitState> {
  const status = await readCheckout(top, 'each', within);
  const { head, branch, upstream, changes, isLeast } = status;
  const lines = changes.length ? await linesOf(top, status, within) : null;
  const conflicts = changes.filter(({ status: kind }) => kind === 'conflicted');
  const inOrder = [...conflicts, ...changes.filter((change) => !conflicts.includes(change))];
  return {
    head,
    branch,
    upstream,
    fetchedAt: upstream && (await within(() => fetchedAt(top))),
    changed: changes.length,
    isLeast,
    conflicts: conflicts.length,
    ...sumOf(lines),
    files: inOrder.slice(0, FILES_SENT).map((change) => fileOf(change, lines)),
  };
}
