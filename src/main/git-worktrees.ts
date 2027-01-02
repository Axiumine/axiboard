// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git commands of a repository's worktrees: list, add, remove, lock, move, prune, repair.

import fs from 'fs';
import path from 'path';
import { run, runCapture, runRaw } from './git-exec';
import { branchExists, errorMessage, refuseOptionLike } from './git-common';

/** What `worktree add` takes to make a new branch, from a start point when one is given. */
function newBranchArgs(targetPath: string, branch: string, startPoint: string, track: boolean): string[] {
  let args: string[] = [];
  if (track) args = ['--track'];
  else if (startPoint) args = ['--no-track'];
  args.push('-b', branch, targetPath);
  if (startPoint) args.push(startPoint);
  return args;
}

/**
 * Check the branch out at targetPath, creating the branch from HEAD if needed.
 *
 * Options, all optional, for the Worktrees tab:
 * - startPoint: the commit a new branch (or a detached checkout) starts from;
 * - createBranch: true or false to skip the "does the branch exist" check;
 * - track: the new branch tracks startPoint (a remote branch). Without it a new
 *   branch made from a start point does not track it, so a feature branch cut
 *   from origin/main does not push to main;
 * - detach: check startPoint out with no branch at all.
 */
export interface WorktreeAddOptions {
  startPoint?: string;
  createBranch?: boolean;
  track?: boolean;
  detach?: boolean;
}

/** What `worktree add` is given after its name, by what is checked out. */
async function addArgs(repo: string, targetPath: string, branch: string, options: WorktreeAddOptions): Promise<string[]> {
  const { startPoint = '', createBranch, track = false, detach = false } = options;
  refuseOptionLike(startPoint, 'Start point');
  if (detach) return ['--detach', targetPath, startPoint || 'HEAD'];
  refuseOptionLike(branch, 'Branch');
  const create = typeof createBranch === 'boolean' ? createBranch : !(await branchExists(repo, branch));
  return create ? newBranchArgs(targetPath, branch, startPoint, track) : [targetPath, branch];
}

/**
 * Answers '' once the worktree is there, or what git said when it made it and a hook (post-checkout) then failed: git
 * keeps that worktree. Any other failure throws.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function worktreeAdd(repo: string, targetPath: string, branch: string, options: WorktreeAddOptions = {}): Promise<string> {
  const args = await addArgs(repo, targetPath, branch, options);
  // What a worktree has at its root: there after a failure, and not before it, means this call made it.
  const link = path.resolve(repo, targetPath, '.git');
  const had = fs.existsSync(link);
  try {
    await run(['worktree', 'add', ...args], repo);
    return '';
  } catch (err) {
    if (had || !fs.existsSync(link)) throw err;
    return errorMessage(err);
  }
}

/**
 * Remove a worktree. Refuses a dirty one unless force; the branch always stays.
 * prune: false keeps the records of other worktrees whose folder is missing
 * (moved by hand, on a drive that is not mounted) instead of dropping them too.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function worktreeRemove(repo: string, targetPath: string, { force = false, prune = true }: { force?: boolean; prune?: boolean } = {}): Promise<void> {
  const args = ['worktree', 'remove'];
  if (force) args.push('--force');
  args.push(targetPath);
  await run(args, repo);
  if (prune)
    try {
      await run(['worktree', 'prune'], repo);
    } catch {
      /* the worktree is gone all the same */
    }
}

/**
 * True when git refused to remove a worktree because it has local changes.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export function isDirtyWorktreeError(err: unknown): boolean {
  return /modified or untracked|use --force|uncommitted|contains modified/i.test(errorMessage(err));
}

/**
 * Parse `git worktree list --porcelain -z`: one record per worktree, the
 * fields NUL-terminated and the records separated by an empty field. The first
 * record is always the main worktree (or the bare repository).
 */
interface WorktreeFields {
  path: string;
  head: string;
  branch: string;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  lockReason: string;
  prunable: boolean;
  prunableReason: string;
}
export interface Worktree extends WorktreeFields {
  isMain: boolean;
}

/** What each line of a record says of its worktree. */
const FIELD_SETTERS: Partial<Record<string, (worktree: WorktreeFields, value: string) => void>> = {
  HEAD: (worktree, value) => {
    worktree.head = value;
  },
  branch: (worktree, value) => {
    worktree.branch = value.replace(/^refs\/heads\//, '');
  },
  detached: (worktree) => {
    worktree.detached = true;
  },
  bare: (worktree) => {
    worktree.bare = true;
  },
  locked: (worktree, value) => {
    worktree.locked = true;
    worktree.lockReason = value;
  },
  prunable: (worktree, value) => {
    worktree.prunable = true;
    worktree.prunableReason = value;
  },
};

function newWorktree(worktreePath: string): WorktreeFields {
  return {
    path: worktreePath,
    head: '',
    branch: '',
    detached: false,
    bare: false,
    locked: false,
    lockReason: '',
    prunable: false,
    prunableReason: '',
  };
}

/** Reads one NUL-terminated field into the record being read; answers the record that stays open. */
function readField(worktrees: WorktreeFields[], current: WorktreeFields | null, field: string): WorktreeFields | null {
  if (!field) {
    if (current) worktrees.push(current);
    return null;
  }
  const space = field.indexOf(' ');
  const key = space === -1 ? field : field.slice(0, space);
  const value = space === -1 ? '' : field.slice(space + 1);
  if (key === 'worktree') {
    if (current) worktrees.push(current);
    return newWorktree(value);
  }
  if (current) FIELD_SETTERS[key]?.(current, value);
  return current;
}

export function parseWorktreeList(output: unknown): Worktree[] {
  const worktrees: WorktreeFields[] = [];
  let current: WorktreeFields | null = null;
  const given: unknown = output || '';
  for (const field of String(given).split('\0')) current = readField(worktrees, current, field);
  if (current) worktrees.push(current);
  return worktrees.map((worktree, index) => ({ ...worktree, isMain: index === 0 }));
}

/** Every worktree of the repository that contains dir, main worktree first. */
export async function worktreeList(dir: string): Promise<Worktree[]> {
  let output: string;
  try {
    output = await runRaw(['worktree', 'list', '--porcelain', '-z'], dir);
  } catch (err) {
    // -z arrived in git 2.36; older versions answer with their usage text.
    if (/unknown switch|usage: git worktree/i.test(errorMessage(err))) {
      throw new Error('Listing worktrees needs git 2.36 or newer', { cause: err });
    }
    throw err;
  }
  return parseWorktreeList(output).map((worktree) => ({ ...worktree, path: path.resolve(worktree.path) }));
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function worktreeLock(repo: string, targetPath: string, reason = ''): Promise<void> {
  const args = ['worktree', 'lock'];
  if (reason) args.push('--reason', reason);
  args.push(targetPath);
  await run(args, repo);
}

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export async function worktreeUnlock(repo: string, targetPath: string): Promise<void> {
  await run(['worktree', 'unlock', targetPath], repo);
}

/**
 * Move a worktree. Git refuses a locked one and the main worktree.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function worktreeMove(repo: string, fromPath: string, toPath: string, { force = false }: { force?: boolean } = {}): Promise<void> {
  const args = ['worktree', 'move'];
  if (force) args.push('--force');
  args.push(fromPath, toPath);
  await run(args, repo);
}

/**
 * Drop the records of worktrees whose folder is gone. With dryRun nothing
 * changes. Returns what git reported: [{ name, reason }], where name is the
 * worktree's entry under .git/worktrees. Git writes that report to stderr.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function worktreePrune(repo: string, { dryRun = false }: { dryRun?: boolean } = {}): Promise<{ name: string; reason: string }[]> {
  const args = ['worktree', 'prune', '--verbose'];
  if (dryRun) args.push('--dry-run');
  const { stderr } = await runCapture(args, repo);
  return stderr
    .split('\n')
    .map((line) => /^Removing worktrees\/(.+?): (.*)$/.exec(line))
    .filter((match): match is RegExpExecArray => match !== null)
    .map(([, name = '', reason = '']) => ({ name, reason: reason.trim() }));
}

/**
 * Fix the links between the repository and its worktrees, e.g. after a manual move.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function worktreeRepair(repo: string, paths: string[] = []): Promise<string> {
  const { stdout, stderr } = await runCapture(['worktree', 'repair', ...paths], repo);
  return [stdout, stderr]
    .map((text) => text.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Delete a local branch. Without force git refuses one that is not merged.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function deleteBranch(repo: string, name: string, { force = false }: { force?: boolean } = {}): Promise<void> {
  refuseOptionLike(name, 'Branch');
  await run(['branch', force ? '-D' : '-d', name], repo);
}

/**
 * True when git refused to delete a branch because it is not merged.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export function isUnmergedBranchError(err: unknown): boolean {
  return /not fully merged/i.test(errorMessage(err));
}
