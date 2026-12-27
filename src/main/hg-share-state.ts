// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-state.ts — what a share, and the repository it was made from, have checked out, and what a share holds
// that would go with its folder.

import fs from 'fs';
import path from 'path';
import { readHg, runHg } from './hg-exec';
import { findNestedRepos, hasGitEntry } from './repo-nested';

/** Every command on a share reads the source's bookmarks, whatever the user's settings turn on. */
const SHARE_EXTENSION = '--config=extensions.share=';
const NULL_NODE = '0'.repeat(40);

export interface Bookmark {
  name: string;
  node: string;
}

export interface Head {
  /** The parent of the working copy; '' before the first commit. */
  node: string;
  /** The active bookmark, or ''. */
  bookmark: string;
  /** The named branch. */
  branch: string;
  /** Whether a merge waits to be committed. */
  merging: boolean;
}

interface LastCommit {
  hash: string;
  time: number;
  subject: string;
}

async function bookmarksOf(root: string): Promise<Bookmark[]> {
  const output = await readHg([SHARE_EXTENSION, 'bookmarks', '--template={bookmark}\\0{node}\\x1e'], root, { raw: true });
  return output
    .split('\x1e')
    .filter((record) => record.includes('\0'))
    .map((record) => {
      const [name = '', node = ''] = record.split('\0');
      return { name, node };
    });
}

async function headOf(root: string): Promise<Head> {
  const template = '--template={branch}\\0{activebookmark}\\0{p1.node}\\0{p2.node}';
  const output = await readHg([SHARE_EXTENSION, 'log', '--rev=wdir()', template], root, { raw: true });
  const [branch = '', bookmark = '', first = '', second = ''] = output.split('\0');
  return { branch, bookmark, node: first === NULL_NODE ? '' : first, merging: second !== NULL_NODE };
}

async function lastCommitOf(root: string): Promise<LastCommit | null> {
  const output = await readHg(['log', '--rev=. - null', '--template={node}\\0{date|hgdate}\\0{desc|firstline}'], root, { raw: true });
  if (!output) return null;
  const [hash = '', date = '', subject = ''] = output.split('\0');
  return { hash, time: Number.parseFloat(date) * 1000, subject };
}

/** hg bookmark, adding or deleting one. */
async function bookmark(root: string, args: readonly string[]): Promise<void> {
  await runHg([SHARE_EXTENSION, 'bookmark', ...args], root);
}

/** Changes and new files, those of the subrepositories too. */
async function hasChanges(folder: string): Promise<boolean> {
  return (await readHg(['status', '--subrepos', '--print0'], folder, { raw: true })) !== '';
}

/** What an unfinished command keeps in the share's own .hg. */
const UNFINISHED: readonly (readonly [string, string])[] = [
  ['rebasestate', 'an unfinished rebase'],
  ['histedit-state', 'an unfinished histedit'],
  ['graftstate', 'an unfinished graft'],
  ['shelvedstate', 'an unfinished unshelve'],
];
/** Folders of the share's own .hg that hold work no commit has. */
const OWN_WORK: readonly (readonly [string, string])[] = [
  ['shelved', 'shelved changes'],
  ['patches', 'mq patches'],
];

function hasEntries(dir: string): boolean {
  try {
    return fs.readdirSync(dir).length > 0;
  } catch {
    return false;
  }
}

/** The folders .hgsub declares: their repositories are part of this one, and status looks into them. */
function subrepoPaths(folder: string): string[] {
  let text: string;
  try {
    text = fs.readFileSync(path.join(folder, '.hgsub'), 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => path.resolve(folder, line.slice(0, line.indexOf('=')).trim()));
}

const isRepo = (dir: string): boolean => hasGitEntry(dir) || fs.existsSync(path.join(dir, '.hg'));

/** A repository inside the share that no status of it shows: its history would go with the folder. */
function strayRepo(folder: string): string {
  const declared = new Set(subrepoPaths(folder));
  const stray = findNestedRepos(folder, isRepo).find((dir) => !declared.has(dir));
  return stray ? `another repository inside it (${path.relative(folder, stray)})` : '';
}

/** What removing the share would lose, in words; '' when nothing. Uncommitted changes are `changes`. */
async function workAtRisk(folder: string): Promise<{ changes: boolean; what: string }> {
  const changes = (await hasChanges(folder)) || (await headOf(folder)).merging;
  if (changes) return { changes, what: 'uncommitted changes' };
  const meta = path.join(folder, '.hg');
  const unfinished = UNFINISHED.find(([file]) => fs.existsSync(path.join(meta, file)));
  const own = OWN_WORK.find(([dir]) => hasEntries(path.join(meta, dir)));
  return { changes, what: unfinished?.[1] ?? own?.[1] ?? strayRepo(folder) };
}

export { SHARE_EXTENSION, bookmarksOf, headOf, lastCommitOf, bookmark, workAtRisk };
