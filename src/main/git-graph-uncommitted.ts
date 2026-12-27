// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-uncommitted.ts — the working tree of a repository as the History
// shows it: the Uncommitted Changes row, with the lines each change adds and
// removes. Built from the primitives of git.ts (the service hands them in, so a
// test can stand in for git).

import { didNotAnswer, readStatus } from './git-exec';
import type { StatusReader } from './git-exec';
import { untrackedLineCounts } from './git-untracked-stats';

export interface PorcelainChange {
  path: string;
  oldPath: string | null;
  code: string;
  status: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
}

export interface GraphChangedFile {
  path: string;
  oldPath: string | null;
  status: string;
  insertions: number;
  deletions: number;
}

export interface GraphUncommitted {
  changeCount: number;
  changes: GraphChangedFile[];
  stagedCount: number;
}

/** What this reads of git.ts. */
export interface UncommittedGit {
  run(args: string[], cwd: string): Promise<string>;
  runRaw?: StatusReader;
  parsePorcelain(output: string): PorcelainChange[];
}

type LineCounts = { insertions: number; deletions: number };

function parseNumstat(output: string): Map<string, LineCounts> {
  const byPath = new Map<string, LineCounts>();
  for (const line of output.split('\n')) {
    if (!line) continue;
    const [ins, del, ...rest] = line.split('\t');
    const filePath = rest.join('\t');
    if (!filePath) continue;
    const renamedTo = filePath.split(' => ').at(1);
    const finalPath = renamedTo === undefined ? filePath : renamedTo.replace(/[{}]/g, '').trim();
    byPath.set(finalPath, {
      insertions: ins === '-' ? 0 : Number(ins) || 0,
      deletions: del === '-' ? 0 : Number(del) || 0,
    });
  }
  return byPath;
}

const STATUS_ARGS: string[] = ['-c', 'core.quotepath=false', '--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all'];

/**
 * `git status -z`, untrimmed. A trim would eat the leading space of the
 * first record (" M a.txt", a change not staged yet) and shift its path by
 * one character ("a.txt" read as ".txt").
 */
export function workingTreeStatus(git: UncommittedGit, dir: string): Promise<string> {
  return readStatus((args, cwd, options) => (git.runRaw ? git.runRaw(args, cwd, options) : git.run(args, cwd)), STATUS_ARGS, dir);
}

/** The changes of the working tree with their line counts, or null when it is clean. */
export async function buildUncommitted(git: UncommittedGit, dir: string): Promise<GraphUncommitted | null> {
  const changes = git.parsePorcelain(await workingTreeStatus(git, dir));
  if (!changes.length) return null;

  let numstat = new Map<string, LineCounts>();
  try {
    numstat = parseNumstat(await git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--numstat', 'HEAD'], dir));
  } catch (err) {
    if (didNotAnswer(err)) throw err;
    // an unborn HEAD, or nothing staged against HEAD yet
  }

  // `git diff` has no line for an untracked file: its lines are counted from the file.
  const untracked = changes.filter((change) => change.status === 'untracked' && !numstat.has(change.path)).map((change) => change.path);
  const lines = await untrackedLineCounts(dir, untracked);
  const files: GraphChangedFile[] = changes.map((change) => {
    const stat = numstat.get(change.path);
    return {
      path: change.path,
      oldPath: change.oldPath,
      status: change.status,
      insertions: stat ? stat.insertions : (lines.get(change.path) ?? 0),
      deletions: stat ? stat.deletions : 0,
    };
  });

  // What a commit would take now (a conflict is not staged until resolved).
  const stagedCount = changes.filter((change) => change.staged && change.status !== 'conflicted').length;
  return { changeCount: files.length, changes: files, stagedCount };
}
