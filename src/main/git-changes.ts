// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging whole files and discarding changes, at the top of the checkout, where git status paths start.

import fs from 'fs';
import path from 'path';
import { readStatusList, run, runRaw, runWithInput } from './git-exec';
import { errorMessage, repoRoot, runOr, STATUS_ARGS } from './git-common';
import { parsePorcelain } from './git-parse';
import type { PorcelainChange } from './git-parse';
import * as changeActions from '../../shared/src/git-change-actions';

/** The top of the checkout that holds dir, and a repository path checked to stay inside it. */
export function stagingTarget(dir: string): Promise<{ top: string }>;
export function stagingTarget(dir: string, filePath: string): Promise<{ top: string; relative: string }>;
export async function stagingTarget(dir: string, filePath?: string): Promise<{ top: string; relative?: string }> {
  const top = await repoRoot(dir);
  if (filePath === undefined) return { top };
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0')) throw new Error('File path is required');
  const absolute = path.resolve(top, filePath);
  const relative = path.relative(top, absolute);
  if (!relative || relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
    throw new Error('File is outside the repository');
  }
  return { top, relative: relative.split(path.sep).join('/') };
}

/** The changes of the checkout at `top`, and whether its untracked files are named one by one (else a folder is one entry). */
export async function workingList(top: string): Promise<{ changes: PorcelainChange[]; whole: boolean }> {
  const { text, whole } = await readStatusList(runRaw, STATUS_ARGS, top);
  return { changes: parsePorcelain(text), whole };
}

export async function workingChanges(top: string): Promise<PorcelainChange[]> {
  return (await workingList(top)).changes;
}

/** Remove the folders between `abs` and `top` that are now empty, nearest first. */
async function pruneEmptyFolders(abs: string, top: string): Promise<void> {
  let dir = path.dirname(abs);
  while (dir !== top && dir.startsWith(top + path.sep)) {
    try {
      await fs.promises.rmdir(dir);
    } catch {
      return;
    }
    dir = path.dirname(dir);
  }
}

async function relativeTo(top: string, paths: string[]): Promise<string[]> {
  const relatives: string[] = [];
  for (const p of paths) relatives.push((await stagingTarget(top, p)).relative);
  return relatives;
}

/** Take the files out of the index: back to HEAD's, or out of it before the first commit. */
async function unstage(top: string, what: string[]): Promise<void> {
  const hasHead = await runOr(['rev-parse', '--verify', '-q', 'HEAD'], top, '');
  if (hasHead.trim()) {
    await run(['reset', '-q', '--', ...what], top);
  } else {
    // Before the first commit there is nothing to reset to: take the files out of the index.
    await run(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...what], top);
  }
}

/** Stage (git add) or unstage (git reset) whole files; `paths` null for every change. */
export async function stageFiles(dir: string, paths: string[] | null, stage: boolean): Promise<void> {
  const { top } = await stagingTarget(dir);
  let relatives: string[] | null = null;
  if (paths !== null) {
    if (!Array.isArray(paths) || !paths.length) throw new Error('No files to stage');
    relatives = await relativeTo(top, paths);
  }
  // -A: a deleted file is staged as deleted, a conflicted one marked resolved.
  if (stage) await run(['add', '-A', '--', ...(relatives || ['.'])], top);
  else await unstage(top, relatives || ['.']);
}

interface Discard {
  changes: PorcelainChange[];
  whole: boolean;
  picked: Map<string, PorcelainChange>;
  left: Set<string>;
}

function reach({ changes, whole, picked, left }: Discard, target: { path: string; dir: boolean } | null): void {
  for (const change of changeActions.discardTargets(changes, target, !whole)) picked.set(change.path, change);
  for (const change of changeActions.discardLeft(changes, target, !whole)) left.add(change.path);
}

/** The changes to discard under `paths` (null for every one), and the folders left as they are. */
async function discardPicks(top: string, paths: string[] | null): Promise<{ targets: PorcelainChange[]; left: Set<string> }> {
  const { changes, whole } = await workingList(top);
  const discard: Discard = { changes, whole, picked: new Map(), left: new Set() };
  if (paths !== null && (!Array.isArray(paths) || !paths.length)) throw new Error('No files to discard');
  if (paths === null) reach(discard, null);
  else for (const p of paths) reach(discard, { path: (await stagingTarget(top, p)).relative, dir: true });
  return { targets: [...discard.picked.values()], left: discard.left };
}

function nothingToDiscard(left: number): Error {
  return new Error(left ? `There are no changes to discard here. ${changeActions.leftNote(left)}` : 'There are no changes to discard here');
}

/**
 * Whether the change is inside a submodule (changed or new files in it, or another commit checked out): restoring its
 * path in this repository does nothing to it. An untracked repository is not one: it goes to the Trash.
 */
const isSubmodule = (top: string, { path: rel, status, worktreeStatus }: PorcelainChange): boolean => status !== 'untracked' && 'Mm?'.includes(worktreeStatus) && fs.existsSync(path.join(top, ...rel.split('/'), '.git'));

/** What is said of the submodules a discard left as they are. */
function submodulesNote(submodules: string[]): string {
  const named = submodules.map((rel) => `"${rel}"`).join(', ');
  return `A discard here does not change a submodule, and ${named} was left as it is: discard inside it, in its own list of changes, or check out in it the commit this repository records.`;
}

async function trashFiles(top: string, untracked: string[], trash: ((abs: string) => unknown) | undefined) {
  const failed: { path: string; error: string }[] = [];
  let trashed = 0;
  for (const rel of untracked) {
    const abs = path.join(top, ...rel.split('/'));
    try {
      await trash?.(abs);
      trashed += 1;
      await pruneEmptyFolders(abs, top);
    } catch (err) {
      failed.push({ path: rel, error: errorMessage(err) || String(err) });
    }
  }
  return { trashed, failed };
}

/**
 * Discard the working-tree changes ("Changes" in the list) of files and
 * folders, `paths` null for every one: a tracked file goes back to its index
 * version (HEAD's when nothing is staged), an untracked file goes to `trash`
 * (shell.trashItem in main) and the folders it leaves empty go too. What is
 * staged stays staged; conflicts are left alone. A new folder the list shows
 * as one entry (too many new files to name them) may hold files Git ignores:
 * it is left as it is, and `left` names it. A submodule is left as it is too:
 * the rest is discarded, and then the call says so, as an error.
 */
export async function discardFiles(dir: string, paths: string[] | null, { trash }: { trash?: (abs: string) => unknown } = {}): Promise<{ restored: number; trashed: number; failed: { path: string; error: string }[]; left: string[] }> {
  const { top } = await stagingTarget(dir);
  const { targets, left } = await discardPicks(top, paths);
  if (!targets.length) throw nothingToDiscard(left.size);
  const submodules = targets.filter((change) => isSubmodule(top, change)).map((change) => change.path);
  const tracked = targets.filter((change) => change.status !== 'untracked' && !submodules.includes(change.path)).map((change) => change.path);
  const untracked = targets.filter((change) => change.status === 'untracked').map((change) => change.path);
  if (untracked.length && typeof trash !== 'function') throw new Error('Untracked files cannot be moved to the Trash here');
  if (tracked.length) {
    await runWithInput(['--literal-pathspecs', 'restore', '--worktree', '--pathspec-from-file=-', '--pathspec-file-nul'], top, tracked.join('\0'));
  }
  const { trashed, failed } = await trashFiles(top, untracked, trash);
  if (submodules.length) throw new Error(submodulesNote(submodules));
  return { restored: tracked.length, trashed, failed, left: [...left] };
}
