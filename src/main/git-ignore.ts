// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-ignore.ts — what an ignore writes (git.ts ignorePaths): one line for each
// path, unless a folder would be taken whole though the caller showed it as one
// row. With more untracked files than the status list holds, a new folder is a
// single entry that reads like a file: its line in .gitignore hides files nobody
// was shown, and every file put there later. So it is written only for a caller
// that says it knows.

import fs from 'fs';
import path from 'path';
import { runEachRecord } from './git-exec';
import type { PorcelainChange } from './git-parse';
import * as ChangeActions from '../../shared/src/git-change-actions';
import type { IgnoredFolder } from '../../shared/src/git-change-actions';
import { isList } from '../common/unknown-values';

/** How long the files of a folder are counted before the question goes without their number. */
const COUNT_TIMEOUT_MS = 15_000;

/** What ignorePaths answers instead of writing: the folders to ask about, and the same in words. */
type FolderRefusal = { ok: false; code: 'FOLDER'; error: string; folders: IgnoredFolder[] };

/** A picked path: as the caller sent it (a row of one folder ends in a slash), and relative to `top`. */
interface Row {
  sent: string;
  relative: string;
}

interface Asked {
  top: string;
  rows: Row[];
  /** The status as main reads it now, and whether it names every untracked file. */
  list: { changes: PorcelainChange[]; whole: boolean };
  /** The folders the caller says it showed as folders and was told to ignore. */
  agreed: unknown;
}

const onDisk = (top: string, relative: string): Promise<fs.Stats> => fs.promises.stat(path.join(top, ...relative.split('/')));

/** Whether the path is a folder; one that is not on disk is when the list has changes under it. */
async function isFolder({ top, list }: Asked, relative: string): Promise<boolean> {
  try {
    return (await onDisk(top, relative)).isDirectory();
  } catch {
    return list.changes.some((change) => change.path.startsWith(`${relative}/`));
  }
}

/**
 * Whether the row the caller picked was one entry for a whole folder: one in
 * the short list, or one it read in an earlier list that this one no longer
 * has. A repository inside the checkout is one entry in the whole list too,
 * and is taken as it always was.
 */
async function standsForFolder(asked: Asked, { sent, relative }: Row): Promise<boolean> {
  const entry = `${relative}/`;
  if (asked.list.changes.some((change) => change.status === 'untracked' && change.path === entry)) return !asked.list.whole;
  return sent.endsWith('/') && isFolder(asked, relative);
}

/** How many files of the folder Git would list, or null when that is not known: it took too long, or a repository is inside. */
async function filesIn(top: string, relative: string): Promise<number | null> {
  const seen = { files: 0, nested: 0 };
  try {
    await runEachRecord(
      ['--literal-pathspecs', 'ls-files', '-z', '--others', '--exclude-standard', '--', relative],
      top,
      (record) => {
        seen[record.endsWith('/') ? 'nested' : 'files'] += 1;
      },
      COUNT_TIMEOUT_MS,
    );
  } catch {
    return null;
  }
  return seen.nested ? null : seen.files;
}

/** The folders shown as one entry that were not agreed to. */
async function unagreedFolders(asked: Asked): Promise<IgnoredFolder[]> {
  const agreed = new Set((isList(asked.agreed) ? asked.agreed : []).map((entry) => String(entry).replace(/\/$/, '')));
  const folders: IgnoredFolder[] = [];
  for (const row of asked.rows) {
    if (agreed.has(row.relative) || !(await standsForFolder(asked, row))) continue;
    folders.push({ path: `${row.relative}/`, files: await filesIn(asked.top, row.relative) });
  }
  return folders;
}

/** The .gitignore lines the paths ask for, or the refusal when one is a folder that was not agreed to. */
async function ignorePlan(asked: Asked): Promise<FolderRefusal | { wanted: string[] }> {
  const folders = await unagreedFolders(asked);
  if (folders.length) return { ok: false, code: 'FOLDER', error: ChangeActions.ignoreFolderError(folders), folders };
  const wanted: string[] = [];
  for (const { relative } of asked.rows) wanted.push(ChangeActions.ignorePattern(relative, await isFolder(asked, relative)));
  return { wanted };
}

export { ignorePlan };
export type { FolderRefusal };
