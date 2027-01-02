// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a review, a landing rule and a two-agent try ask git of a repository or worktree.

import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_BASES, measuresFrom } from '../../../common/checks/default-bases';
import type { BranchBase } from '../../../common/ipc/git-changes-answers';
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

/** Names as they are and from the top of the repository, whatever the user's configuration says, and a name given back as a path, not a pattern. */
const PLAIN = ['-c', 'core.quotePath=false', '-c', 'diff.noprefix=false', '-c', 'diff.mnemonicPrefix=false', '-c', 'diff.relative=false', '--literal-pathspecs'];
/** What the app reads is git's own diff: no program of the user's configuration writes it or converts a file. */
const OWN_DIFF = ['--no-ext-diff', '--no-textconv', '--no-color'];
/** How many files one `hash-object` is given: a command line has a limit. */
const HASHED_AT_ONCE = 200;

async function out(git: RunGit, folder: string, args: string[]): Promise<string | null> {
  const { code, stdout } = await git([...PLAIN, ...args], folder);
  return code === 0 ? stdout : null;
}

const UNREAD = 'git could not read the changes of this folder.';

/** What git printed. A change that could not be read is not an empty one: it throws. */
async function must(git: RunGit, folder: string, args: string[]): Promise<string> {
  const text = await out(git, folder, args);
  if (text === null) throw new Error(UNREAD);
  return text;
}

/** The diff that shows a new file. */
async function newFileDiff(git: RunGit, top: string, file: string): Promise<string> {
  // git ends with 1 when the two differ, as they always do here; another end means it did not show the file.
  const { code, stdout } = await git([...PLAIN, 'diff', ...OWN_DIFF, '--no-index', '--', '/dev/null', file], top);
  if (code !== 0 && code !== 1) throw new Error(UNREAD);
  return stdout;
}

/** The top of the repository, from where git names every file; `folder` when git cannot say. */
async function topOf(git: RunGit, folder: string): Promise<string> {
  return (await out(git, folder, ['rev-parse', '--show-toplevel']))?.trim() || folder;
}

export async function headOf(git: RunGit, folder: string): Promise<string> {
  const head = await out(git, folder, ['rev-parse', '--verify', 'HEAD']);
  if (head === null) throw new Error('This folder has no commit to look at.');
  return head.trim();
}

export async function branchOf(git: RunGit, folder: string): Promise<string> {
  return (await out(git, folder, ['rev-parse', '--abbrev-ref', 'HEAD']))?.trim() ?? '';
}

/** Of the places these branches say the work left them, the latest one; null when none says. */
async function latestBase(git: RunGit, folder: string, from: string, refs: readonly string[]): Promise<BranchBase | null> {
  const current = from === 'HEAD' ? await branchOf(git, folder) : '';
  const commit = from === 'HEAD' ? '' : from;
  let best: BranchBase | null = null;
  for (const ref of refs) {
    const base = (await out(git, folder, ['merge-base', from, ref]))?.trim();
    if (!base || !measuresFrom(ref, base, { current, commit })) continue;
    if (best === null || (await out(git, folder, ['merge-base', '--is-ancestor', best.commit, base])) !== null) best = { ref, commit: base };
  }
  return best;
}

/** Where the branch of a folder left the main line, and by which main branch that is known; null when none says. */
export const branchBaseOf = (git: RunGit, folder: string): Promise<BranchBase | null> => latestBase(git, folder, 'HEAD', DEFAULT_BASES);

/** The commit the work of `from` starts from: where it left `target`, else the default branch. */
export async function baseOf(git: RunGit, folder: string, target?: string, from = 'HEAD'): Promise<string> {
  const ofTarget = target ? await latestBase(git, folder, from, [`origin/${target}`, target]) : null;
  return (ofTarget ?? (await latestBase(git, folder, from, DEFAULT_BASES)))?.commit ?? (await headOf(git, folder));
}

/** The records of an output of `-z`. */
const records = (text: string): string[] => text.split('\0').filter(Boolean);

export async function untrackedOf(git: RunGit, folder: string): Promise<string[]> {
  return records(await must(git, await topOf(git, folder), ['ls-files', '--others', '--exclude-standard', '-z']));
}

/** What changes when a file git cannot hash changes: a link to a folder or to nothing. */
async function stampOf(file: string): Promise<string> {
  try {
    const { size, mtimeMs } = await lstat(file);
    return `${size} ${mtimeMs}`;
  } catch {
    return 'gone';
  }
}

/** The contents of the new files, as hashes. A repository inside this one ends with a slash: it is not of the work. */
async function contentsOf(git: RunGit, top: string, untracked: readonly string[]): Promise<string> {
  const files = untracked.filter((file) => !file.endsWith('/'));
  const parts: string[] = [];
  for (let at = 0; at < files.length; at += HASHED_AT_ONCE) {
    const some = files.slice(at, at + HASHED_AT_ONCE);
    const hashes = await out(git, top, ['hash-object', '--', ...some]);
    if (hashes !== null) parts.push(hashes);
    else for (const file of some) parts.push((await out(git, top, ['hash-object', '--', file])) ?? (await stampOf(path.join(top, file))));
  }
  return parts.join('\n');
}

/** '' when nothing is uncommitted; else a hash that changes with any change of what is. */
export async function dirtyOf(git: RunGit, folder: string): Promise<string> {
  const top = await topOf(git, folder);
  const diff = await must(git, top, ['diff', ...OWN_DIFF, 'HEAD', '--binary']);
  const untracked = await untrackedOf(git, top);
  if (!diff && !untracked.length) return '';
  return createHash('sha256')
    .update(diff)
    .update(untracked.join('\0'))
    .update(await contentsOf(git, top, untracked))
    .digest('hex');
}

/** The records of `diff --name-status -z`: the status, then one path, or two for a rename or a copy. */
function namedChanges(text: string): FileChange[] {
  const parts = records(text);
  const changes: FileChange[] = [];
  let at = 0;
  while (at + 1 < parts.length) {
    const status = String(parts[at]);
    const [first = '', second = first] = parts.slice(at + 1, at + 3);
    const isMoved = status.startsWith('R') || status.startsWith('C');
    changes.push(isMoved ? { status, path: second, from: first } : { status, path: first });
    at += isMoved ? 3 : 2;
  }
  return changes;
}

/** The files that differ from `base`, committed or not; `to` stops at that commit. */
export async function changesOf(git: RunGit, folder: string, base: string, to?: string): Promise<FileChange[]> {
  const changes = namedChanges(await must(git, folder, ['diff', '--name-status', '-M', '-z', base, ...(to ? [to] : [])]));
  if (to) return changes;
  return [...changes, ...(await untrackedOf(git, folder)).map((file) => ({ status: 'A', path: file }))];
}

export async function countsOf(git: RunGit, folder: string, base: string): Promise<FileCount[]> {
  const counted = records(await must(git, folder, ['diff', ...OWN_DIFF, '--numstat', '--no-renames', '-z', base])).map((row) => {
    const [added = '', removed = '', ...name] = row.split('\t');
    return { path: name.join('\t'), added: Number(added) || 0, removed: Number(removed) || 0 };
  });
  return [...counted, ...(await untrackedOf(git, folder)).map((file) => ({ path: file, added: 0, removed: 0 }))];
}

/** The diff of one file from `base`, by both its names when it was renamed; '' when it does not differ. */
export async function fileDiffOf(git: RunGit, folder: string, base: string, { path: file, from }: Omit<FileChange, 'status'>): Promise<string> {
  const top = await topOf(git, folder);
  const diff = await must(git, top, ['diff', ...OWN_DIFF, '-M', base, '--', ...(from === undefined ? [] : [from]), file]);
  if (diff) return diff;
  const isNew = (await must(git, top, ['ls-files', '--others', '--exclude-standard', '-z', '--', file])) !== '';
  return isNew ? newFileDiff(git, top, file) : '';
}

/** The diff from `base` without the files of `without`, with the new files git does not follow yet. */
export async function diffOf(git: RunGit, folder: string, base: string, without: (path: string) => boolean): Promise<string> {
  const top = await topOf(git, folder);
  // A file renamed from one that is left out would show what it held.
  const changed = (await changesOf(git, top, base)).filter((change) => !without(change.path) && !(change.from !== undefined && without(change.from)));
  const untracked = new Set(await untrackedOf(git, top));
  const followed = changed.filter((change) => !untracked.has(change.path)).flatMap((change) => (change.from === undefined ? [change.path] : [change.from, change.path]));
  const parts = followed.length ? [await must(git, top, ['diff', ...OWN_DIFF, '-M', base, '--', ...followed])] : [];
  for (const change of changed.filter((one) => untracked.has(one.path) && !one.path.endsWith('/'))) {
    parts.push(await newFileDiff(git, top, change.path));
  }
  return parts.join('');
}
