// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a review, a landing rule and a two-agent try ask git of a repository or worktree.

import { createHash } from 'node:crypto';
import { DEFAULT_BASES } from '../../../common/checks/default-bases';
import type { RunGit } from '../../merge-queue/worktree-git';

export interface FileChange {
  status: string;
  path: string;
  from?: string;
}

export interface FileCount {
  path: string;
  added: number;
  removed: number;
}

async function out(git: RunGit, folder: string, args: string[]): Promise<string | null> {
  const { code, stdout } = await git(args, folder);
  return code === 0 ? stdout : null;
}

export async function headOf(git: RunGit, folder: string): Promise<string> {
  const head = await out(git, folder, ['rev-parse', '--verify', 'HEAD']);
  if (head === null) throw new Error('This folder has no commit to look at.');
  return head.trim();
}

export async function branchOf(git: RunGit, folder: string): Promise<string> {
  return (await out(git, folder, ['rev-parse', '--abbrev-ref', 'HEAD']))?.trim() ?? '';
}

/** The commit the work of `from` starts from: where it left the default branch (or `target`). */
export async function baseOf(git: RunGit, folder: string, target?: string, from = 'HEAD'): Promise<string> {
  const refs = [...(target ? [`origin/${target}`, target] : []), ...DEFAULT_BASES];
  for (const ref of refs) {
    const base = await out(git, folder, ['merge-base', from, ref]);
    if (base !== null) return base.trim();
  }
  return headOf(git, folder);
}

const lines = (text: string | null): string[] => (text ?? '').split('\n').filter(Boolean);

export async function untrackedOf(git: RunGit, folder: string): Promise<string[]> {
  return lines(await out(git, folder, ['ls-files', '--others', '--exclude-standard']));
}

/** '' when nothing is uncommitted; else a hash that changes with any change of what is. */
export async function dirtyOf(git: RunGit, folder: string): Promise<string> {
  const diff = (await out(git, folder, ['diff', 'HEAD', '--binary'])) ?? '';
  const untracked = await untrackedOf(git, folder);
  if (!diff && !untracked.length) return '';
  const contents = untracked.length ? await out(git, folder, ['hash-object', '--', ...untracked]) : '';
  return createHash('sha256')
    .update(diff)
    .update(untracked.join('\n'))
    .update(contents ?? '')
    .digest('hex');
}

/** The files that differ from `base`, committed or not; `to` stops at that commit. */
export async function changesOf(git: RunGit, folder: string, base: string, to?: string): Promise<FileChange[]> {
  const rows = lines(await out(git, folder, ['diff', '--name-status', '-M', base, ...(to ? [to] : [])]));
  const changes = rows.map((row): FileChange => {
    const [status = '', first = '', second] = row.split('\t');
    return second === undefined ? { status, path: first } : { status, path: second, from: first };
  });
  if (to) return changes;
  return [...changes, ...(await untrackedOf(git, folder)).map((path) => ({ status: 'A', path }))];
}

export async function countsOf(git: RunGit, folder: string, base: string): Promise<FileCount[]> {
  const rows = lines(await out(git, folder, ['diff', '--numstat', base]));
  const counted = rows.map((row) => {
    const [added = '', removed = '', ...path] = row.split('\t');
    return { path: path.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
  });
  return [...counted, ...(await untrackedOf(git, folder)).map((path) => ({ path, added: 0, removed: 0 }))];
}

/** The diff from `base` without the files of `without`, with the new files git does not follow yet. */
export async function diffOf(git: RunGit, folder: string, base: string, without: (path: string) => boolean): Promise<string> {
  const changed = (await changesOf(git, folder, base)).filter(({ path }) => !without(path));
  const untracked = new Set(await untrackedOf(git, folder));
  const followed = changed.filter(({ path }) => !untracked.has(path)).flatMap(({ path, from }) => (from ? [from, path] : [path]));
  const parts = followed.length ? [(await out(git, folder, ['diff', '-M', base, '--', ...followed])) ?? ''] : [];
  for (const { path } of changed.filter((change) => untracked.has(change.path))) {
    // git ends with 1 when the two differ, as they always do here.
    parts.push((await git(['diff', '--no-index', '--', '/dev/null', path], folder)).stdout);
  }
  return parts.join('');
}
