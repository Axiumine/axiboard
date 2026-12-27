// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-ops.ts — the git commands the software factory needs, over an injected `git` (the wiring builds it from git-exec.ts).
//
// A command that fails (a non-zero code where the caller does not expect one) throws an Error that names the git command
// and carries its stderr. The few commands whose code is an answer (merge-base --is-ancestor, a merge, git show of a file
// that may not be there) read the code themselves.

import { createBranchOps } from './git-branch';
import { askAgain } from './net-retry';
import type { Sleep } from './net-retry';

/** Runs `git <args>` in `cwd` and says how it ended; it never rejects for a non-zero code. */
type Git = (args: string[], cwd: string) => Promise<{ code: number; stdout: string; stderr: string }>;

/**
 * One changed file of a branch: its status letter (A, M, D, R, C, T) and its path (the new one for a rename or a copy).
 * A rename or a copy also carries `from`, the path it came from: every check looks at both.
 */
export interface FileChange {
  status: string;
  path: string;
  from?: string;
}

/** Where the dependencies, the scripts or the version of package.json differ between two commits. */
export interface PackageChanges {
  dependencies: boolean;
  scripts: boolean;
  version: boolean;
  /** The sharedRef field (the commit of shared/ an app is built with) differs. */
  sharedRef: boolean;
}

interface DiffOptions {
  maxBytes: number;
  /** Paths left out of the diff, from the root of the repository. */
  without?: string[];
}

/** `files`: the files with a conflict, when it was asked to stay in the checkout for someone to resolve. */
type MergeResult = { ok: true } | { ok: false; conflict: string; files?: string[] };

/** What a package.json pulls in: the four maps, and the fields that force a version of anything below them. */
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'overrides', 'resolutions'];
/** The scripts of a package.json, and the configuration of the tools that check it (a change there can make a check pass without testing). */
const SCRIPT_FIELDS = ['scripts', 'jest', 'eslintConfig', 'c8', 'nyc', 'mocha', 'ava', 'husky', 'lint-staged', 'simple-git-hooks'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A field of package.json in a form that compares equal when the field does, whatever the order of its keys (a field that is not there is an empty map). */
function fingerprint(value: unknown): string {
  if (value !== undefined && !isRecord(value)) return JSON.stringify(value);
  const entries = Object.entries(value ?? {});
  return JSON.stringify(entries.toSorted(([a], [b]) => a.localeCompare(b)));
}

/** The parts of `git diff --name-status -z` output as changes: a rename or a copy lists the old path, then the new one, and both are kept. */
function parseNameStatus(output: string): FileChange[] {
  const parts = output.split('\0');
  parts.pop(); // what follows the last NUL
  const changes: FileChange[] = [];
  while (parts.length > 0) {
    const [code = '', first = ''] = parts.splice(0, 2);
    const status = code.charAt(0);
    if (status === 'R' || status === 'C') changes.push({ status, path: parts.shift() ?? first, from: first });
    else changes.push({ status, path: first });
  }
  return changes;
}

/**
 * Every diff the factory reads shows submodules whatever the configuration says: `diff.ignoreSubmodules` of the person, or
 * `ignore = all` in a .gitmodules file, would hide a pointer that moved, and with it the escalation to a person.
 */
const SHOW_SUBMODULES = '--ignore-submodules=none';

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function failure(args: string[], result: { code: number; stderr: string }): Error {
  return new Error(`git ${args.join(' ')} failed (${result.code}): ${result.stderr.trim()}`);
}

/** Runs git and returns its stdout; a failure throws with the command and git's stderr. */
async function must(git: Git, args: string[], cwd: string): Promise<string> {
  const result = await git(args, cwd);
  if (result.code !== 0) throw failure(args, result);
  return result.stdout;
}

/** A branch of the remote is at this commit, or the remote has no such branch. */
async function remoteHead(git: Git, repoDir: string, branch: string): Promise<string | null> {
  const out = await must(git, ['ls-remote', 'origin', `refs/heads/${branch}`], repoDir);
  return out.trim().split('\t')[0] || null;
}

/** Removes a worktree and, when asked, its branch; a branch that cannot be deleted is reported, not thrown. */
async function removeWorktree(git: Git, repoDir: string, path: string, deleteBranch: string | undefined): Promise<{ branchError: string | null }> {
  await must(git, ['worktree', 'remove', '--force', path], repoDir);
  if (deleteBranch === undefined) return { branchError: null };
  const result = await git(['branch', '-D', deleteBranch], repoDir);
  return { branchError: result.code === 0 ? null : result.stderr.trim() || `git branch -D ${deleteBranch} failed` };
}

async function isAncestor(git: Git, dir: string, a: string, b: string): Promise<boolean> {
  const args = ['merge-base', '--is-ancestor', a, b];
  const result = await git(args, dir);
  if (result.code === 0) return true;
  if (result.code === 1) return false;
  throw failure(args, result);
}

/** The files of the checkout that a merge left with a conflict. */
async function unmerged(git: Git, dir: string): Promise<string[]> {
  return (await must(git, ['diff', '--name-only', '--diff-filter=U', '-z'], dir)).split('\0').filter(Boolean);
}

/**
 * Merges `ref` into the checkout. A conflict is undone and git's words come back; with `keep` it stays in the checkout, and the
 * files that have it are named. Any other failure is undone whatever was asked.
 */
async function merge(git: Git, dir: string, ref: string, { keep = false }: { keep?: boolean } = {}): Promise<MergeResult> {
  const result = await git(['merge', '--no-edit', ref], dir);
  if (result.code === 0) return { ok: true };
  const conflict = `${result.stdout}${result.stderr}`.trim();
  const files = keep ? await unmerged(git, dir) : [];
  if (files.length > 0) return { ok: false, conflict, files };
  await git(['merge', '--abort'], dir);
  return { ok: false, conflict };
}

/** The merge that is open in the checkout: the files that still have a conflict (none when all are resolved and only the commit is missing); null when no merge is open. */
async function openMerge(git: Git, dir: string): Promise<string[] | null> {
  const head = await git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], dir);
  return head.code === 0 ? unmerged(git, dir) : null;
}

async function packageFileAt(git: Git, dir: string, ref: string, file: string): Promise<Record<string, unknown> | null> {
  const result = await git(['show', `${ref}:${file}`], dir);
  return result.code === 0 ? parseJson(result.stdout) : null;
}

const isPackageFile = (file: string): boolean => file === 'package.json' || file.endsWith('/package.json');

/** The package.json files a branch touched (a rename counts at both paths), and the root one whatever it did. */
async function packageFiles(git: Git, dir: string, baseRef: string): Promise<string[]> {
  const names = await must(git, ['diff', '--name-only', '--no-renames', '-z', SHOW_SUBMODULES, `${baseRef}...HEAD`], dir);
  return [...new Set(['package.json', ...names.split('\0').filter(isPackageFile)])];
}

/** Where one package.json differs between `baseRef` and HEAD. */
async function packageFileChanges(git: Git, dir: string, baseRef: string, file: string): Promise<PackageChanges> {
  const [before, after] = await Promise.all([packageFileAt(git, dir, baseRef, file), packageFileAt(git, dir, 'HEAD', file)]);
  const both = before !== null && after !== null;
  const scripts = both && SCRIPT_FIELDS.some((field) => fingerprint(before[field]) !== fingerprint(after[field]));
  const version = both && JSON.stringify(before.version) !== JSON.stringify(after.version);
  const either = before !== null || after !== null;
  const dependencies = either && DEPENDENCY_FIELDS.some((field) => fingerprint(before?.[field]) !== fingerprint(after?.[field]));
  const sharedRef = either && fingerprint(before?.sharedRef) !== fingerprint(after?.sharedRef);
  return { dependencies, scripts, version, sharedRef };
}

/**
 * Whether the dependencies, the scripts or the version of a package.json differ between `baseRef` and HEAD, in the root
 * one and in every other the branch touched (companion/package.json too: the check command of the root may call into it),
 * a rename into or out of a path showing as a change of its content.
 */
async function packageChanges(git: Git, dir: string, baseRef: string): Promise<PackageChanges> {
  const files = await packageFiles(git, dir, baseRef);
  const each = await Promise.all(files.map((file) => packageFileChanges(git, dir, baseRef, file)));
  return {
    dependencies: each.some((one) => one.dependencies),
    scripts: each.some((one) => one.scripts),
    version: each.some((one) => one.version),
    sharedRef: each.some((one) => one.sharedRef),
  };
}

/**
 * The names of the files in one folder of the tree of `ref` (its root for ''), as paths from the root of the repository; a
 * folder that is not there has none. It reads the commit, so the checkout in `dir` (a branch's, say) changes nothing of it.
 */
async function treeNames(git: Git, dir: string, ref: string, folder: string): Promise<string[]> {
  const out = await must(git, ['ls-tree', '--name-only', '-z', ref, ...(folder === '' ? [] : [`${folder}/`])], dir);
  return out.split('\0').filter((name) => name !== '');
}

/** The mode git gives a submodule in `git diff --raw`. */
const SUBMODULE_MODE = '160000';

/**
 * The submodules whose commit the branch moved (or that it added or removed): the paths of the entries of
 * `git diff --raw -z` whose old or new mode is 160000, which a change of a file never has.
 */
async function submoduleChanges(git: Git, dir: string, baseRef: string): Promise<string[]> {
  const parts = (await must(git, ['diff', '--raw', '--no-renames', '-z', SHOW_SUBMODULES, `${baseRef}...HEAD`], dir)).split('\0');
  const moved: string[] = [];
  // An entry is `:<old mode> <new mode> <old id> <new id> <status>`, then, after a NUL, its path.
  while (parts.length > 1) {
    const [header = '', file = ''] = parts.splice(0, 2);
    const [oldMode, newMode] = header.slice(1).split(' ');
    if (oldMode === SUBMODULE_MODE || newMode === SUBMODULE_MODE) moved.push(file);
  }
  return moved;
}

/** Checks out the submodules of a new worktree (and theirs, recursively): a worktree starts with their folders empty. */
async function initSubmodules(git: Git, dir: string): Promise<void> {
  await must(git, ['submodule', 'update', '--init', '--recursive'], dir);
}

/** The diff of the branch against its base, without the paths of `without`, cut at `maxBytes` with a last line that says so. */
async function diff(git: Git, dir: string, baseRef: string, { maxBytes, without = [] }: DiffOptions): Promise<string> {
  const left = without.length === 0 ? [] : ['--', ...without.map((file) => `:(top,exclude,literal)${file}`)];
  const full = Buffer.from(await must(git, ['diff', SHOW_SUBMODULES, `${baseRef}...HEAD`, ...left], dir));
  if (full.length <= maxBytes) return full.toString();
  return `${full.subarray(0, maxBytes).toString()}\n[diff cut at ${maxBytes} bytes]\n`;
}

/** The full messages of the commits of `base..HEAD`, oldest first (without the signature lines a `log.showSignature` of the person would add). */
async function commitMessages(git: Git, dir: string, baseRef: string): Promise<string[]> {
  const out = await must(git, ['log', '--reverse', '--no-show-signature', '--format=%B%x00', `${baseRef}..HEAD`], dir);
  return out
    .split('\0')
    .map((message) => message.trim())
    .filter(Boolean);
}

/** Every path a commit of the branch added, also one that a later commit took away again: what a push would send. A merge counts for what it added itself. */
async function addedPaths(git: Git, dir: string, baseRef: string): Promise<string[]> {
  const out = await must(git, ['log', '-c', '--no-show-signature', '--format=', '--name-only', '--no-renames', '--diff-filter=A', '-z', `${baseRef}..HEAD`], dir);
  return [...new Set(out.split('\0').filter(Boolean))];
}

interface NewWorktree {
  repoDir: string;
  path: string;
  branch: string;
  startPoint: string;
}

/** The git commands of the factory over `git`, the one the wiring builds from git-exec.ts; a read of the remote that the network fails is tried again after `sleep`. */
function createGitOps(git: Git, sleep?: Sleep) {
  const read: Git = (args, cwd) =>
    askAgain(
      () => git(args, cwd),
      (result) => (result.code === 0 ? null : result.stderr),
      sleep,
    );
  return {
    fetch: async (repoDir: string, refs: string[]): Promise<void> => {
      await must(read, ['fetch', 'origin', ...refs], repoDir);
    },
    addWorktree: async ({ repoDir, path, branch, startPoint }: NewWorktree): Promise<void> => {
      await must(git, ['worktree', 'add', '-b', branch, path, startPoint], repoDir);
    },
    removeWorktree: (repoDir: string, path: string, { deleteBranch }: { deleteBranch?: string } = {}) => removeWorktree(git, repoDir, path, deleteBranch),
    head: async (dir: string): Promise<string> => (await must(git, ['rev-parse', 'HEAD'], dir)).trim(),
    changes: async (dir: string, baseRef: string): Promise<FileChange[]> => parseNameStatus(await must(git, ['diff', '--name-status', '-z', SHOW_SUBMODULES, `${baseRef}...HEAD`], dir)),
    diff: (dir: string, baseRef: string, options: DiffOptions) => diff(git, dir, baseRef, options),
    commitMessages: (dir: string, baseRef: string) => commitMessages(git, dir, baseRef),
    addedPaths: (dir: string, baseRef: string) => addedPaths(git, dir, baseRef),
    isClean: async (dir: string): Promise<boolean> => (await must(git, ['status', '--porcelain'], dir)).trim() === '',
    push: async (dir: string, branch: string): Promise<void> => {
      await must(git, ['push', '-u', 'origin', branch], dir);
    },
    remoteHead: (repoDir: string, branch: string) => remoteHead(read, repoDir, branch),
    isAncestor: (dir: string, a: string, b: string) => isAncestor(git, dir, a, b),
    merge: (dir: string, ref: string, options?: { keep?: boolean }) => merge(git, dir, ref, options),
    openMerge: (dir: string) => openMerge(git, dir),
    abortMerge: async (dir: string): Promise<void> => {
      await must(git, ['merge', '--abort'], dir);
    },
    packageChanges: (dir: string, baseRef: string) => packageChanges(git, dir, baseRef),
    submoduleChanges: (dir: string, baseRef: string) => submoduleChanges(git, dir, baseRef),
    treeNames: (dir: string, ref: string, folder: string) => treeNames(git, dir, ref, folder),
    initSubmodules: (dir: string) => initSubmodules(git, dir),
    ...createBranchOps(git, read),
  };
}

export { createGitOps };
