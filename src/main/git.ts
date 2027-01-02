// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.js — the few git commands Axiboard runs itself, for project worktrees.
//
// Every call goes through git-exec.ts: execFile with an argv array and no
// shell, so a path or branch name can never be read as shell syntax. Errors
// carry git's stderr as their message. Nothing here is used unless a project
// attaches a folder "on a branch", opens the Git tab, or manages worktrees in
// the Worktrees tab.
//
// Here are the reads of a checkout's state, the branches, the diffs and the file editor. Its parts: git-worktrees.ts,
// git-history.ts, git-changes.ts (staging and discarding), git-exclude.ts (ignoring), git-reads.ts (the Git Graph's
// reads) and git-common.ts.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { didNotAnswer, readStatusList, run, runRaw, runWithInput } from './git-exec';
import type { GitError } from './git-exec';
import { parsePorcelain, parseShortStat } from './git-parse';
import type { PorcelainChange, ShortStat } from './git-parse';
import { untrackedLineCounts } from './git-untracked-stats';
import { assertEditable, readText, writeUnchanged } from './edited-file';
import { notTakenOut, withoutLines } from './git-discard-lines';
import { ownWriteAsync } from './agent-setup/own-writes';
import { branchExists, errorMessage, MAX_DIFF_LENGTH, refuseOptionLike, runDiff, runOr, safeRelativePath, STATUS_ARGS } from './git-common';
import { stageFiles, stagingTarget, workingChanges } from './git-changes';
import { parseCommits } from './git-history';
import type { Commit } from './git-history';
import { present } from '../common/present';
import { buildPartialPatch, canPickLines, changedLineIndices, parseUnifiedDiff } from '../../shared/src/git-diff-model';
import type { DiffHunk } from '../../shared/src/git-diff-model';

type DiffSide = 'unstaged' | 'staged';

async function version(): Promise<string | null> {
  try {
    return await run(['--version']);
  } catch {
    return null;
  }
}

/** With `strict`, a git that did not answer in time rejects instead of saying "no". */
async function isGitRepo(dir: string, { strict = false }: { strict?: boolean } = {}): Promise<boolean> {
  try {
    return (await run(['rev-parse', '--is-inside-work-tree'], dir)) === 'true';
  } catch (err) {
    if (strict && didNotAnswer(err)) throw err;
    return false;
  }
}

/** True when git accepts name as a new branch name. */
async function isValidBranchName(repo: string, name: unknown): Promise<boolean> {
  if (typeof name !== 'string' || !name || name.startsWith('-')) return false;
  try {
    await run(['check-ref-format', '--branch', name], repo);
    return true;
  } catch {
    return false;
  }
}

/**
 * Local and remote-tracking branches, for picking what a new worktree checks
 * out or starts from: { local: [{ name, head, upstream }], remote: [{ name, remote, head }] }.
 */
interface LocalBranch {
  name: string;
  head: string;
  upstream: string;
}
interface RemoteBranch {
  name: string;
  remote: string;
  head: string;
}

async function listBranches(repo: string): Promise<{ local: LocalBranch[]; remote: RemoteBranch[] }> {
  const [output, remoteNames] = await Promise.all([runRaw(['for-each-ref', '--format=%(refname)%00%(objectname:short)%00%(upstream:short)%00%(symref)', 'refs/heads', 'refs/remotes'], repo), runOr(['remote'], repo, '')]);
  // A remote's name can hold a slash (team/fork), so match the longest one.
  const remotes = remoteNames
    .split('\n')
    .map((name) => name.trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const local: LocalBranch[] = [];
  const remote: RemoteBranch[] = [];
  for (const line of output.split('\n')) {
    if (!line) continue;
    const [first, head, upstream, symref] = line.split('\0');
    if (symref) continue; // origin/HEAD only points at another branch
    const ref = present(first, 'ref');
    if (ref.startsWith('refs/heads/')) local.push({ name: ref.slice('refs/heads/'.length), head: present(head, 'head'), upstream: upstream || '' });
    else if (ref.startsWith('refs/remotes/')) {
      const name = ref.slice('refs/remotes/'.length);
      remote.push({ name, remote: remotes.find((r) => name.startsWith(r + '/')) || present(name.split('/')[0], 'remote name'), head: present(head, 'head') });
    }
  }
  return { local, remote };
}

/** Local branches whose tip is already contained in base. */
async function mergedBranches(repo: string, base: string): Promise<string[]> {
  refuseOptionLike(base, 'Base branch');
  const output = await run(['for-each-ref', '--format=%(refname:short)', '--merged', base, 'refs/heads'], repo);
  return output ? output.split('\n').filter(Boolean) : [];
}

/** The branch work is merged into: origin's default branch, else main or master. */
async function defaultBranch(repo: string): Promise<string> {
  try {
    const remoteHead = await run(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], repo);
    if (remoteHead) return remoteHead;
  } catch {
    // No origin/HEAD: main or master is looked for below.
  }
  for (const name of ['main', 'master']) {
    if (await branchExists(repo, name)) return name;
  }
  return '';
}

async function gitCommonDir(dir: string): Promise<string> {
  const out = await run(['rev-parse', '--git-common-dir'], dir);
  return path.resolve(dir, out);
}

/**
 * Branch, whether anything is modified or untracked, and ahead/behind
 * upstream. With `withPaths`, also `changed`: the changed paths, relative to
 * the worktree's root (an untracked folder as one).
 */
type GitStatus = { branch: string; dirty: boolean; ahead: number | null; behind: number | null; changed?: string[] };

async function status(dir: string, { withPaths = false }: { withPaths?: boolean } = {}): Promise<GitStatus> {
  const branch = await run(['rev-parse', '--abbrev-ref', 'HEAD'], dir);
  // -z keeps unusual names whole, and runRaw the leading space of the first record.
  const porcelain = withPaths ? await runRaw(['status', '--porcelain=v1', '-z'], dir) : await run(['status', '--porcelain'], dir);
  let ahead: number | null = null;
  let behind: number | null = null;
  try {
    const counts = await run(['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], dir);
    const [b, a] = counts.split(/\s+/).map(Number);
    if (Number.isFinite(a) && Number.isFinite(b)) {
      ahead = present(a, 'ahead count');
      behind = present(b, 'behind count');
    }
  } catch {
    // No upstream: how far ahead and behind stays unknown.
  }
  const result: GitStatus = { branch, dirty: porcelain.length > 0, ahead, behind };
  if (withPaths) result.changed = parsePorcelain(porcelain).map((change) => change.path);
  return result;
}

type GitOperation = 'rebase' | 'merge' | 'cherry-pick' | 'revert' | 'bisect';

function gitOperation(gitDir: string): GitOperation | null {
  const exists = (name: string): boolean => fs.existsSync(path.join(gitDir, name));
  if (exists('rebase-merge') || exists('rebase-apply')) return 'rebase';
  if (exists('MERGE_HEAD')) return 'merge';
  if (exists('CHERRY_PICK_HEAD')) return 'cherry-pick';
  if (exists('REVERT_HEAD')) return 'revert';
  if (exists('BISECT_LOG')) return 'bisect';
  return null;
}

/** Read-only state used by the project Git tab. */
type GitSnapshot = {
  git: true;
  branch: string;
  detached: boolean;
  head: string;
  dirty: boolean;
  ahead: number | null;
  behind: number | null;
  operation: GitOperation | null;
  changes: PorcelainChange[];
  stats: ShortStat;
  commits: Commit[];
};

const finiteOrNull = (text: string | undefined): number | null => {
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
};

/** How far ahead of and behind upstream `git rev-list --left-right --count` counts; null without an upstream. */
function aheadBehind(counts: string): Pick<GitSnapshot, 'ahead' | 'behind'> {
  const [behind, ahead] = counts ? counts.trim().split(/\s+/) : [];
  return { ahead: finiteOrNull(ahead), behind: finiteOrNull(behind) };
}

/** The stats of the diff against HEAD, with the lines of the untracked files, which git does not count. */
async function statsOf(dir: string, statOutput: string, changes: PorcelainChange[]): Promise<ShortStat> {
  const stats = parseShortStat(statOutput);
  const untracked = changes.filter((change) => change.status === 'untracked').map((change) => change.path);
  for (const lines of (await untrackedLineCounts(dir, untracked)).values()) stats.insertions += lines;
  return stats;
}

const operationIn = (dir: string, gitDirOutput: string): GitOperation | null => (gitDirOutput ? gitOperation(path.resolve(dir, gitDirOutput.trim())) : null);

async function snapshot(dir: string, { commitLimit = 20 }: { commitLimit?: number } = {}): Promise<GitSnapshot | { git: false }> {
  if (!(await isGitRepo(dir, { strict: true }))) return { git: false };

  const [branchName, head, { text: porcelain, whole }, counts, logOutput, statOutput, gitDirOutput] = await Promise.all([
    runOr(['rev-parse', '--abbrev-ref', 'HEAD'], dir),
    runOr(['rev-parse', '--short', 'HEAD'], dir),
    readStatusList(runRaw, STATUS_ARGS, dir),
    runOr(['rev-list', '--left-right', '--count', '@{upstream}...HEAD'], dir, ''),
    runOr(['log', `-${Math.max(1, Math.min(100, commitLimit || 20))}`, '--date=iso-strict', '--pretty=format:%H%x00%h%x00%an%x00%aI%x00%s%x1e'], dir, ''),
    runOr(['diff', '--no-color', '--shortstat', 'HEAD', '--'], dir, ''),
    runOr(['rev-parse', '--git-dir'], dir, ''),
  ]);

  const changes = parsePorcelain(porcelain);
  const stats = await statsOf(dir, statOutput, changes);
  const detached = branchName.trim() === 'HEAD';

  return {
    git: true,
    branch: detached ? '' : branchName.trim(),
    detached,
    head: head.trim(),
    dirty: changes.length > 0,
    ...(!whole && { untrackedFolded: true }),
    ...aheadBehind(counts),
    operation: operationIn(dir, gitDirOutput),
    changes,
    stats,
    commits: parseCommits(logOutput),
  };
}

/** Return a read-only unified diff for one currently changed file. */
async function fileDiff(dir: string, filePath: string): Promise<{ path: string; diff: string; truncated: boolean }> {
  const { absolute, relative } = safeRelativePath(dir, filePath);
  const change = (await workingChanges(dir)).find((item) => item.path === relative || item.path === filePath);
  if (!change) throw new Error('File is not currently changed');

  let diff: string;
  if (change.status === 'untracked') {
    const nullPath = process.platform === 'win32' ? 'NUL' : '/dev/null';
    diff = await runDiff(['diff', '--no-color', '--no-index', '--no-ext-diff', '--unified=3', '--', nullPath, absolute], dir, { allowExitCodes: [1] });
  } else {
    try {
      diff = await runDiff(['diff', '--no-color', '--no-ext-diff', '--unified=3', 'HEAD', '--', relative], dir);
    } catch {
      const [staged, unstaged] = await Promise.all([runOr(['diff', '--no-color', '--cached', '--no-ext-diff', '--unified=3', '--', relative], dir, '', runDiff), runOr(['diff', '--no-color', '--no-ext-diff', '--unified=3', '--', relative], dir, '', runDiff)]);
      diff = [staged, unstaged].filter(Boolean).join('\n');
    }
  }

  const truncated = diff.length > MAX_DIFF_LENGTH;
  if (truncated) diff = diff.slice(0, MAX_DIFF_LENGTH) + '\n\n… diff truncated by Axiboard …\n';
  return { path: relative, diff, truncated };
}

// --- Staging: files, hunks and lines -----------------------------------------
// The Git tab stages and unstages like a Git client: whole files with git add /
// git reset, and the lines picked in a diff with a patch of those lines that
// git apply writes to the index (git-diff-model.js builds it). Lines that are
// discarded are taken out of the working file here (git-discard-lines.ts).
// Everything runs at the top of the checkout, where git status paths and diff
// paths start. A patch is made of the diff's bytes, one character each, so a
// file of any encoding keeps its own.

// --no-textconv: the lines of a converted text are not the file's.
const DIFF_ARGS: string[] = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', '--unified=3'];

/** A diff's bytes as they are read: to be shown, as the UTF-8 they mostly are. */
const shownText = (raw: string): string => Buffer.from(raw, 'latin1').toString('utf8');

function diffId(raw: string): string {
  // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- names a diff's bytes, to see that it is still the one shown: not a security use
  return crypto.createHash('sha1').update(raw, 'latin1').digest('hex'); // eslint-disable-line sonarjs/hashing -- names a diff's bytes, to see that it is still the one shown: not a security use
}

/**
 * One side of a changed file's diff: 'unstaged' (index → working tree; an
 * untracked file shows as new) or 'staged' (HEAD → index; a staged rename with
 * its old path). `diffId` names the exact text, so lines picked in it can be
 * staged only while the file still has that diff.
 */
type SideDiff = { path: string; side: DiffSide; diff: string; truncated: boolean; diffId: string; change: PorcelainChange };

/** The side's diff as git writes it, a byte a character: what a patch is made of. */
async function rawSideDiff(dir: string, filePath: string, side: unknown, extra: readonly string[] = []): Promise<SideDiff> {
  if (side !== 'unstaged' && side !== 'staged') throw new Error('Unknown side of the diff');
  const { top, relative } = await stagingTarget(dir, filePath);
  const change = (await workingChanges(top)).find((item) => item.path === relative);
  if (!change) throw new Error('File is not currently changed');
  const bytes = { encoding: 'latin1' as const };
  const args = [...DIFF_ARGS, ...extra];
  let diff: string;
  if (side === 'unstaged' && change.status === 'untracked') {
    const nullPath = process.platform === 'win32' ? 'NUL' : '/dev/null';
    diff = await runDiff([...args, '--no-index', '--', nullPath, relative], top, { ...bytes, allowExitCodes: [1] });
  } else if (side === 'unstaged') {
    diff = await runDiff([...args, '--', relative], top, bytes);
  } else {
    const paths = change.oldPath ? [change.oldPath, relative] : [relative];
    diff = await runDiff([...args, '--cached', '-M', '--', ...paths], top, bytes);
  }
  const truncated = shownText(diff).length > MAX_DIFF_LENGTH;
  return { path: relative, side, diff, truncated, diffId: diffId(diff), change };
}

async function sideDiff(dir: string, filePath: string, side: unknown): Promise<SideDiff> {
  const read = await rawSideDiff(dir, filePath, side);
  // What git holds as binary may have a text a program of the user's makes of it (textconv): that one is shown. No line
  // of it is ever picked: a pick is counted in the diff itself, which has none.
  const seen = parseUnifiedDiff(read.diff).binary ? await rawSideDiff(dir, filePath, side, ['--textconv']) : read;
  const diff = shownText(seen.diff);
  return { ...read, truncated: seen.truncated, diff: seen.truncated ? diff.slice(0, MAX_DIFF_LENGTH) + '\n\n… diff truncated by Axiboard …\n' : diff };
}

/** Fails when the file's diff is no longer the one the lines were picked in (code 'STALE'), or is too long to be picked from. */
function assertPickable(current: SideDiff, expectedDiffId: string): void {
  if (current.diffId !== expectedDiffId) {
    const error: GitError = new Error('The file changed since its diff was shown. Look at it again and pick the lines again.');
    error.code = 'STALE';
    throw error;
  }
  if (current.truncated) throw new Error('This diff is too long to stage in parts: stage the whole file');
}

/** What is done with picked lines: staged, unstaged, or taken out of the working file. */
type LinesAction = DiffSide | 'discard';

const VERBS: Record<LinesAction, string> = { unstaged: 'stage', staged: 'unstage', discard: 'discard' };

/** Write a patch of some lines, in the diff's own bytes, to the index; for the staged side, take it out. */
async function applyToIndex(top: string, patch: string, side: DiffSide): Promise<void> {
  const args = ['apply', '--cached', '--recount', '--whitespace=nowarn'];
  if (side === 'staged') args.push('--reverse');
  args.push('-');
  try {
    await runWithInput(args, top, Buffer.from(patch, 'latin1'));
  } catch (err) {
    throw new Error(`Could not ${VERBS[side]} these lines: ${errorMessage(err)}`, { cause: err });
  }
}

/** Take the picked unstaged lines out of the working file: a plain file that stays one. A new or deleted file goes as a whole. */
async function takeOut(top: string, relative: string, picked: { hunks: readonly DiffHunk[]; chosen: ReadonlySet<number> }): Promise<void> {
  const abs = path.join(top, ...relative.split('/'));
  await assertEditable(abs);
  const next = withoutLines(await fs.promises.readFile(abs, 'latin1'), picked.hunks, picked.chosen);
  if (next === null) throw new Error(notTakenOut(await run(['check-attr', '-z', 'filter', '--', relative], top)));
  await ownWriteAsync([abs], () => fs.promises.writeFile(abs, next, 'latin1'));
}

/** Of the lines given, those the diff changes. */
function pickedOf(changed: number[], lines: unknown): number[] {
  const picked = new Set((Array.isArray(lines) ? (lines as unknown[]) : []).filter((i): i is number => Number.isInteger(i)));
  return changed.filter((i) => picked.has(i));
}

/** The diff the lines were picked in, read into hunks; refused when parts of it cannot go on their own. */
async function pickableDiff(dir: string, filePath: string, action: LinesAction, expectedDiffId: string): Promise<{ current: SideDiff; parsed: ReturnType<typeof parseUnifiedDiff> }> {
  const current = await rawSideDiff(dir, filePath, action === 'discard' ? 'unstaged' : action);
  assertPickable(current, expectedDiffId);
  const parsed = parseUnifiedDiff(current.diff);
  const whole = action === 'discard' && (parsed.isNew || parsed.isDeleted);
  if (whole || !canPickLines(parsed)) throw new Error(`This change can only be ${action === 'discard' ? 'discarded' : 'staged'} as a whole file`);
  return { current, parsed };
}

/**
 * Stage the picked lines of the unstaged diff, unstage the picked lines of the staged diff, or discard (`discard`)
 * picked lines of the unstaged one. `lines` are indices in diff.split('\n') of the diff named by `expectedDiffId`;
 * when the file's diff is no longer that one the call fails with code 'STALE' and nothing changes.
 */
async function stageLines(dir: string, filePath: string, side: LinesAction, ...picks: [expectedDiffId: string, lines: unknown]): Promise<{ whole: boolean }> {
  const [expectedDiffId, lines] = picks;
  const { current, parsed } = await pickableDiff(dir, filePath, side, expectedDiffId);
  const changed = changedLineIndices(parsed);
  const chosen = pickedOf(changed, lines);
  if (!chosen.length) throw new Error(`Pick the lines to ${VERBS[side]} first`);
  const { top } = await stagingTarget(dir);
  if (side !== 'discard' && chosen.length === changed.length) {
    // Every line: the same as the whole file, and git add / reset handle it best.
    await stageFiles(top, [current.path, ...(current.change.oldPath ? [current.change.oldPath] : [])], side === 'unstaged');
    return { whole: true };
  }
  if (side === 'discard') await takeOut(top, current.path, { hunks: parsed.hunks, chosen: new Set(chosen) });
  // A patch taken out of what it was made of (the index) is built the other way round.
  else await applyToIndex(top, String(buildPartialPatch(parsed, new Set(chosen), { reverse: side === 'staged' })), side);
  return { whole: false };
}

// ── Editing a changed file from the diff ─────────────────────────────

// nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- a file's content version, to see that it did not change before a save: not a security use
const fileVersion = (buffer: Uint8Array): string => crypto.createHash('sha1').update(buffer).digest('hex'); // eslint-disable-line sonarjs/hashing -- a file's content version, to see that it did not change before a save: not a security use

/** A file of the checkout that may be written: on disk, a plain file, not a link out of it. */
async function editablePath(dir: string, filePath: string): Promise<{ top: string; relative: string; abs: string }> {
  const { top, relative } = await stagingTarget(dir, filePath);
  const abs = path.join(top, ...relative.split('/'));
  await assertEditable(abs);
  return { top, relative, abs };
}

/**
 * A changed file to edit in the Git tab: its text on disk, the version to save
 * it against, and `base`, what its unstaged changes are measured from while it
 * is edited: the staged copy (as checkout would write it, line endings
 * included), nothing for an untracked file, the text itself for a file in
 * conflict, which has no staged copy.
 */
async function readEditableFile(dir: string, filePath: string): Promise<{ content: string; version: string; base: string }> {
  const { top, relative, abs } = await editablePath(dir, filePath);
  const { buffer, content } = await readText(abs);
  const change = (await workingChanges(top)).find((item) => item.path === relative);
  let base: string;
  if (change?.status === 'untracked') base = '';
  else if (change?.status === 'conflicted') base = content;
  else {
    try {
      base = await runRaw(['cat-file', '--filters', `:${relative}`], top);
    } catch {
      base = '';
    }
  }
  return { content, version: fileVersion(buffer), base };
}

/**
 * Write an edited file to the working tree; the index is left as it is, so the edit shows
 * as a change to stage. With `expectedVersion` (from readEditableFile) a file changed on
 * disk since is not overwritten: the answer says CHANGED, with the version now on disk.
 */
async function saveEditedFile(dir: string, filePath: string, content: string, expectedVersion?: string): Promise<{ ok: true; version: string } | { ok: false; code: 'CHANGED'; error: string; version: string }> {
  if (typeof content !== 'string') throw new Error('No text to save');
  const { abs } = await editablePath(dir, filePath);
  return writeUnchanged(abs, content, expectedVersion, fileVersion);
}

export { run, runRaw, version, isGitRepo, isValidBranchName, listBranches, mergedBranches, defaultBranch, gitCommonDir, status, parsePorcelain, snapshot, fileDiff, sideDiff, stageLines, readEditableFile, saveEditedFile };
export { branchExists, repoRoot, safeRelativePath } from './git-common';
export { deleteBranch, isDirtyWorktreeError, isUnmergedBranchError, parseWorktreeList, worktreeAdd, worktreeList, worktreeLock, worktreeMove, worktreePrune, worktreeRemove, worktreeRepair, worktreeUnlock } from './git-worktrees';
export { lastCommit, parseLogWithStat, unpushedCommits } from './git-history';
export { discardFiles, stageFiles } from './git-changes';
export { excludeLocally, ignorePaths, isIgnored, stagedVersion } from './git-exclude';
export { blobAtRevision, configListIncludes, forEachRef, isShallowRepo, logWithParents, remoteList, rootCommitHashes, stashList, tagExists, toGitPath, userDetails } from './git-reads';
