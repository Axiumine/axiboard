// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Mercurial repository as a source of the Overview reads it: the branch, the changed files and the latest changesets.
// Mercurial is started only in a folder that is one of its repositories; where it is not installed, that is told.
import fs from 'node:fs';
import path from 'node:path';
import type { HgChangeset, HgState } from '../../../shared/src/overview/sources-git';
import { present } from '../../common/present';
import { codeOf, messageOf } from '../../common/unknown-values';
import { readHg } from '../hg-exec';
import { splitUser } from '../hg-graph-rev';
import { hgRootOf, hgStatus } from '../hg-status';
import { fileIn } from './folder-look';
import type { Within } from './git-read';
import { SourceError } from './reading';

export const MERCURIAL_MISSING = 'Mercurial is not installed on this computer';

const READ_MS = 15_000;
const CHANGESETS = 20;
const FIELDS = 'node=node, user=author, at=date|hgdate, subject=desc|firstline';

/** The work of Mercurial, with a missing program told as what it is. */
export async function toldByHg<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw codeOf(error) === 'hg-missing' ? new SourceError(MERCURIAL_MISSING, { code: 'hg-missing' }) : new SourceError(messageOf(error));
  }
}

async function firstLineOf(folder: string, name: string): Promise<string> {
  try {
    const found = await fileIn(folder, name);
    return found ? present((await fs.promises.readFile(found.file, 'utf8')).split('\n')[0], 'first line').trim() : '';
  } catch {
    return '';
  }
}

/** The bookmark that is active, else the branch, as Mercurial keeps them: a repository where neither was ever set is on `default`. */
async function branchOf(root: string): Promise<string> {
  const kept = path.join(root, '.hg');
  return (await firstLineOf(kept, 'bookmarks.current')) || (await firstLineOf(kept, 'branch')) || 'default';
}

function changesetOf(line: string): HgChangeset {
  const row = JSON.parse(line) as { node: string; user: string; at: string; subject: string };
  return { hash: row.node, subject: row.subject, author: splitUser(row.user).name, at: Number(row.at.split(' ')[0]) * 1000 };
}

export async function readHgState(dir: string, within: Within): Promise<HgState> {
  const root = hgRootOf(dir) ?? dir;
  const changes = await within(() => hgStatus(dir, { timeoutMs: READ_MS }));
  const log = await within(() => readHg(['log', `--limit=${CHANGESETS + 1}`, `--template={dict(${FIELDS})|json}\\n`], dir, { timeoutMs: READ_MS }));
  const changesets = log.split('\n').filter(Boolean).map(changesetOf);
  return {
    branch: await branchOf(root),
    changed: changes.length,
    conflicts: changes.filter(({ status }) => status === 'conflicted').length,
    changesets: changesets.slice(0, CHANGESETS),
    hasMore: changesets.length > CHANGESETS,
  };
}
