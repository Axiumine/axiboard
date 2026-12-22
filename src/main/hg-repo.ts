// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-repo.ts — what the modules of hg.ts share: the repository of a folder, the parents of its working directory,
// and the paths of the page on their way to hg, checked to stay inside the repository and out of .hg, then given
// as literal `path:` patterns.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { readHg } from './hg-exec';
import { hgRootOf } from './hg-status';
import type { PorcelainChange } from './git-parse';
import { isList } from '../common/unknown-values';

/** The node of no changeset, short. */
const NULL_NODE = '000000000000';

/** The root of the repository that holds `dir`; an error when none does. */
function rootOf(dir: string): string {
  const root = hgRootOf(dir);
  if (root === null) throw new Error('This folder is not in a Mercurial repository');
  return root;
}

/** Mercurial's own folder, as any filesystem may spell it: nothing there is the page's to read or write. */
const isMeta = (segment: string): boolean => /^\.hg[. ]*$/i.test(segment);

/** A path of the page as hg names it: from the root, with forward slashes. */
function repoPath(root: string, filePath: unknown): string {
  if (typeof filePath !== 'string' || !filePath || filePath.includes('\0')) throw new Error('File path is required');
  const relative = path.relative(root, path.resolve(root, filePath));
  const parts = relative.split(path.sep);
  if (!relative || parts[0] === '..' || path.isAbsolute(relative) || parts.some(isMeta)) {
    throw new Error('File is outside the repository');
  }
  return parts.join('/');
}

/** The paths of a list the page sent, each checked; `none` is what an empty one says. */
function repoPaths(root: string, paths: unknown, none: string): string[] {
  if (!isList(paths) || !paths.length) throw new Error(none);
  return paths.map((filePath) => repoPath(root, filePath));
}

/**
 * Call `use` with one pattern that names every path literally, through a list file: no command line grows with
 * the number of files. Never with no path, which hg would read as every file.
 */
async function withPatterns<T>(paths: readonly string[], use: (pattern: string) => Promise<T>): Promise<T> {
  if (!paths.length) throw new Error('No files');
  const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'axiboard-hg-'));
  try {
    const list = path.join(folder, 'list');
    await fs.promises.writeFile(list, paths.map((file) => `path:${file}`).join('\0'));
    return await use(`listfile0:${list}`);
  } finally {
    await fs.promises.rm(folder, { recursive: true, force: true });
  }
}

/** The parent revision's copy of a file, as an update would write it; '' when the parent has none. */
function parentCopy(root: string, relative: string): Promise<string> {
  return readHg(['cat', '--decode', '--rev=.', '--', `path:${relative}`], root, { raw: true, allowExitCodes: [1] });
}

/** A rename is made of its old name and its new one; any other change of one path. */
function pathsOf(change: PorcelainChange): string[] {
  return change.status === 'renamed' && change.oldPath ? [change.oldPath, change.path] : [change.path];
}

interface WorkingDir {
  /** The active bookmark, else the named branch. */
  branch: string;
  /** The first parent, short; '' before the first commit. */
  head: string;
  /** Whether there is a second parent: a merge not committed yet. */
  merging: boolean;
}

async function workingDir(root: string): Promise<WorkingDir> {
  const template = '--template={branch}\\0{activebookmark}\\0{p1.node|short}\\0{p2.node|short}';
  const output = await readHg(['log', '--rev=wdir()', template], root, { raw: true });
  const [branch = '', bookmark = '', first = '', second = ''] = output.split('\0');
  return { branch: bookmark || branch, head: first === NULL_NODE ? '' : first, merging: second !== NULL_NODE };
}

export { rootOf, repoPath, repoPaths, withPatterns, parentCopy, pathsOf, workingDir };
export type { WorkingDir };
