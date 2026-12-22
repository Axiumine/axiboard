// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg.ts — the Mercurial twins of what projects.ts calls on git.ts: the same arguments and the same shapes, so
// the Git tab's views read a Mercurial repository too. The diffs are in hg-diff.ts, what the Changes list does
// in hg-changes.ts, editing in hg-edit.ts.
//
// The files chosen for the next commit are kept by the repository's root (hg-status.ts hgRootOf), whatever
// folder of it is given here.

import fs from 'fs';
import path from 'path';
import { readHg, runHg } from './hg-exec';
import { hgRootOf, hgStatus, parseStatus } from './hg-status';
import { rootOf, withPatterns, workingDir } from './hg-repo';
import { parseShortStat } from './git-parse';
import type { PorcelainChange, ShortStat } from './git-parse';
import { untrackedLineCounts } from './git-untracked-stats';
import type { snapshot as gitSnapshot, status as gitStatus } from './git';

type Snapshot = Extract<Awaited<ReturnType<typeof gitSnapshot>>, { git: true }>;

function isDirectory(dir: string): boolean {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

/** Whether the folder is in a Mercurial repository: a look at the folders, hg is not started. */
function isHgRepo(dir: string): Promise<boolean> {
  return Promise.resolve(isDirectory(dir) && hgRootOf(dir) !== null);
}

/** Put a folder under Mercurial (hg init, no commit). */
async function hgInit(dir: string): Promise<void> {
  await runHg(['init'], dir);
}

/**
 * Branch (the active bookmark, else the named branch) and whether anything is changed or untracked; ahead and
 * behind are not known without asking the other repository. With `withPaths`, the changed paths too.
 */
async function status(dir: string, { withPaths = false }: { withPaths?: boolean } = {}): ReturnType<typeof gitStatus> {
  const root = rootOf(dir);
  const [{ branch }, changes] = await Promise.all([workingDir(root), hgStatus(root)]);
  return {
    branch, dirty: changes.length > 0, ahead: null, behind: null,
    ...(withPaths && { changed: changes.map((change) => change.path) }),
  };
}

/** The files a command leaves in the middle of an operation, and what the views call it. */
const STATE_FILES: readonly (readonly [string, Snapshot['operation']])[] = [
  ['rebasestate', 'rebase'], ['histedit-state', 'rebase'], ['shelvedstate', 'rebase'], ['graftstate', 'cherry-pick'],
];

function operationOf(root: string, merging: boolean, changes: readonly PorcelainChange[]): Snapshot['operation'] {
  const has = (name: string): boolean => fs.existsSync(path.join(root, '.hg', name));
  const state = STATE_FILES.find(([name]) => has(name));
  if (state) return state[1];
  if (merging || changes.some((change) => change.status === 'conflicted')) return 'merge';
  return has('bisect.state') ? 'bisect' : null;
}

const LOG_TEMPLATE = '--template={node}\\0{node|short}\\0{author|person}\\0{date|rfc3339date}\\0{desc|firstline}\\x1e';

async function recentCommits(root: string, limit: number): Promise<Snapshot['commits']> {
  const max = Math.max(1, Math.min(100, Math.trunc(limit) || 20));
  const output = await readHg(['log', '--rev=reverse(::.) - null', `--limit=${max}`, LOG_TEMPLATE], root, { raw: true });
  return output.split('\x1e').filter(Boolean).map((record) => {
    const [hash = '', shortHash = '', author = '', date = '', subject = ''] = record.split('\0');
    return { hash, shortHash, author, date, subject };
  });
}

/** The lines of the parent's copies of these files, a binary one counting none. */
async function parentLines(root: string, paths: readonly string[]): Promise<number> {
  if (!paths.length) return 0;
  const template = '--template={ifcontains("\\0", data, "0", count(splitlines(data)))}\\n';
  const output = await withPatterns(paths, (pattern) =>
    readHg(['cat', '--rev=.', template, '--', pattern], root, { allowExitCodes: [1] }));
  return output.split('\n').reduce((sum, lines) => sum + Number(lines), 0);
}

/**
 * The lines added and removed against the parent: what `hg diff` counts, and what it does not, the files not
 * added yet and those gone from disk.
 */
async function lineStats(root: string): Promise<ShortStat> {
  const [summary, listed] = await Promise.all([
    readHg(['diff', '--git', '--stat'], root),
    readHg(['status', '--unknown', '--deleted', '--print0'], root, { raw: true }),
  ]);
  const stats = parseShortStat(summary.split('\n').at(-1));
  const entries = parseStatus(listed);
  const pathsWith = (letter: string): string[] => entries.filter((entry) => entry.letter === letter).map((entry) => entry.path);
  for (const lines of (await untrackedLineCounts(root, pathsWith('?'))).values()) stats.insertions += lines;
  stats.deletions += await parentLines(root, pathsWith('!'));
  return stats;
}

/** Read-only state used by the project's version control tab, in the shape of git.ts snapshot. */
async function snapshot(dir: string, { commitLimit = 20 }: { commitLimit?: number } = {}): ReturnType<typeof gitSnapshot> {
  if (!await isHgRepo(dir)) return { git: false };
  const root = rootOf(dir);
  const [work, changes, commits, stats] = await Promise.all([
    workingDir(root), hgStatus(root), recentCommits(root, commitLimit), lineStats(root),
  ]);
  return {
    git: true,
    branch: work.branch,
    detached: false,
    head: work.head,
    dirty: changes.length > 0,
    ahead: null,
    behind: null,
    operation: operationOf(root, work.merging, changes),
    changes,
    stats,
    commits,
  };
}

export { isHgRepo, hgInit, status, snapshot };
export { sideDiff, fileDiff, readStagedChanges } from './hg-diff';
export { stageFiles, stageLines, discardFiles, ignorePaths } from './hg-changes';
export { readEditableFile, saveEditedFile } from './hg-edit';
