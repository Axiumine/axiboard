// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the parts of git.ts share: the folder's checkout, the answer git may refuse, and checks on names and paths.

import path from 'path';
import { didNotAnswer, run, runRaw } from './git-exec';
import { fieldsOf } from '../common/unknown-values';

/** What is said of a worktree that git made although a hook of it then failed. */
export const hookWarning = (said: string): string => `The worktree is there, but a hook of it failed: ${said}`;

export const errorMessage = (err: unknown): string => {
  const message: unknown = fieldsOf(err).message || '';
  return String(message);
};

export const MAX_DIFF_LENGTH = 256 * 1024;

/** `git status` as the Git tab reads it: every untracked file by name. */
export const STATUS_ARGS: string[] = ['status', '--porcelain=v1', '-z', '--untracked-files=all'];

/**
 * A diff as git writes it. One of a very large file is longer than the room git's answer has: what had come by then is
 * given, which is far over MAX_DIFF_LENGTH, so that it is shown cut and none of its lines is picked.
 */
export async function runDiff(args: string[], cwd: string, options?: Parameters<typeof runRaw>[2]): Promise<string> {
  try {
    return await runRaw(args, cwd, options);
  } catch (err) {
    const { code, stdout } = fieldsOf(err);
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return String(stdout);
    throw err;
  }
}

/** The output of git, or `fallback` when git says no. A git that did not answer in time is not a no: it rejects. */
export async function runOr(args: string[], cwd: string, fallback = '', read: (args: string[], cwd: string) => Promise<string> = runRaw): Promise<string> {
  try {
    return await read(args, cwd);
  } catch (err) {
    if (didNotAnswer(err)) throw err;
    return fallback;
  }
}

/** Top-level directory of the checkout that contains dir. Rejects outside a repo. */
export async function repoRoot(dir: string): Promise<string> {
  return run(['rev-parse', '--show-toplevel'], dir);
}

export async function branchExists(repo: string, name: string): Promise<boolean> {
  try {
    await run(['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], repo);
    return true;
  } catch {
    return false;
  }
}

// A value that git would read as an option instead of a name.
export function refuseOptionLike(value: unknown, label: string): void {
  if (typeof value === 'string' && value.startsWith('-')) throw new Error(`${label} cannot start with "-"`);
}

export function safeRelativePath(dir: string, filePath: string): { absolute: string; relative: string } {
  if (typeof filePath !== 'string' || !filePath) throw new Error('File path is required');
  const absolute = path.resolve(dir, filePath);
  const relative = path.relative(dir, absolute);
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('File is outside the repository');
  }
  return { absolute, relative };
}

/** `record` without the line breaks it opens and closes with. */
export function trimNewlines(record: string): string {
  let start = 0;
  let end = record.length;
  while (start < end && record.charAt(start) === '\n') start += 1;
  while (end > start && record.charAt(end - 1) === '\n') end -= 1;
  return record.slice(start, end);
}
