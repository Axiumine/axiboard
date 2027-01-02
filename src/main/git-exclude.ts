// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Git is told to leave alone (.gitignore, info/exclude), whether it does, and the staged copy of a file.

import fs from 'fs';
import path from 'path';
import { execGit, run, runRaw } from './git-exec';
import { repoRoot } from './git-common';
import { stagingTarget, workingList } from './git-changes';
import { ignorePlan } from './git-ignore';
import type { FolderRefusal } from './git-ignore';
import { codeOf } from '../common/unknown-values';
import * as changeActions from '../../shared/src/git-change-actions';

/**
 * What the file editor marks a file's changed lines against: the staged copy
 * of `filePath` (an absolute path) as checkout would write it, or null when git
 * has none to give (not in a repository, untracked, in conflict, too big).
 */
export async function stagedVersion(filePath: string): Promise<string | null> {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || filePath.includes('\0')) return null;
  try {
    const abs = await fs.promises.realpath(filePath);
    const top = await repoRoot(path.dirname(abs));
    const relative = path
      .relative(await fs.promises.realpath(top), abs)
      .split(path.sep)
      .join('/');
    return await runRaw(['cat-file', '--filters', `:0:${relative}`], top);
  } catch {
    return null;
  }
}

/** The text of `file`, empty when there is none. */
async function textOf(file: string): Promise<string> {
  try {
    return await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw err;
    return '';
  }
}

const linesOf = (text: string): string[] => text.split('\n').map((line) => line.replace(/\r$/, ''));

/** `file` with `patterns` added after its text, one a line. Added to, never written again: what it holds stays byte for byte. */
async function append(file: string, text: string, patterns: string[]): Promise<void> {
  const lead = text && !text.endsWith('\n') ? '\n' : '';
  await fs.promises.appendFile(file, `${lead}${patterns.join('\n')}\n`);
}

/** Take what Git tracks under `relatives` out of the index; answers how many files that is. */
async function untrackUnder(top: string, relatives: string[]): Promise<number> {
  const listed = await runRaw(['--literal-pathspecs', 'ls-files', '-z', '--', ...relatives], top);
  const count = listed.split('\0').filter(Boolean).length;
  if (count) await run(['--literal-pathspecs', 'rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', ...relatives], top);
  return count;
}

async function rowsOf(top: string, paths: string[]): Promise<{ sent: string; relative: string }[]> {
  const rows: { sent: string; relative: string }[] = [];
  for (const sent of paths) rows.push({ sent, relative: (await stagingTarget(top, sent)).relative });
  return rows;
}

/**
 * Add files and folders to the .gitignore at the top of the checkout, one
 * anchored line each (git-change-actions.js ignorePattern), never twice. With
 * `untrack`, what Git tracks under them first leaves the index (git rm
 * --cached): the files stay on disk and the removal is staged. A folder shown
 * as one entry is taken only when `folders` names it, else nothing is done.
 */
export async function ignorePaths(dir: string, paths: string[], { untrack = false, folders }: { untrack?: boolean; folders?: unknown } = {}): Promise<{ patterns: string[]; untracked: number } | FolderRefusal> {
  const { top } = await stagingTarget(dir);
  if (!Array.isArray(paths) || !paths.length) throw new Error('No files to add to .gitignore');
  const rows = await rowsOf(top, paths);
  const plan = await ignorePlan({ top, rows, list: await workingList(top), agreed: folders });
  if (!('wanted' in plan)) return plan;
  const untracked = untrack
    ? await untrackUnder(
        top,
        rows.map((row) => row.relative),
      )
    : 0;
  const file = path.join(top, '.gitignore');
  const text = await textOf(file);
  const present = new Set(linesOf(text));
  const patterns = [...new Set(plan.wanted)].filter((line) => !present.has(line));
  if (patterns.length) await append(file, text, patterns);
  return { patterns, untracked };
}

/**
 * Whether Git ignores `name` in dir: true or false, null when dir is not in a
 * repository (or Git cannot run). A tracked file is not ignored, as for
 * `git check-ignore` itself.
 */
export function isIgnored(dir: string, name: string): Promise<boolean | null> {
  return new Promise((resolve) => {
    execGit(['check-ignore', '-q', '--', name], dir, (err) => {
      if (!err) resolve(true);
      else resolve(err.code === 1 ? false : null);
    });
  });
}

/**
 * Ignore one file of dir in this clone only: an anchored line in the
 * repository's info/exclude, which is never committed and is shared by its
 * worktrees. Never twice. Returns { pattern, file }.
 */
export async function excludeLocally(dir: string, name: string): Promise<{ pattern: string; file: string }> {
  const prefix = (await runRaw(['rev-parse', '--show-prefix'], dir)).trim();
  const pattern = changeActions.ignorePattern(prefix + name, false);
  const file = path.resolve(dir, await run(['rev-parse', '--git-path', 'info/exclude'], dir));
  const text = await textOf(file);
  if (!linesOf(text).includes(pattern)) {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await append(file, text, [pattern]);
  }
  return { pattern, file };
}
