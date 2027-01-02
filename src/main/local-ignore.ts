// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// local-ignore.ts — keeps a folder's local files (local.sh may hold secrets) out of commits, in Git and in
// Mercurial. A folder that is both needs both.
//
// Mercurial has no info/exclude: a file of this clone's own, .hg/axiboard-ignore, is named in .hg/hgrc
// (ui.ignore.axiboard). A project folder that is a repository gets a managed block in its .hgignore.

import fs from 'fs';
import path from 'path';
import * as git from './git';
import { readHg } from './hg-exec';
import { setHgrcValue } from './hg-actions-hgrc';
import { hgRootOf } from './hg-status';
import { isHgRoot } from './vcs-detect';
import { fileText, type FileText } from './text-bytes';
import { codeOf } from '../common/unknown-values';

const EXCLUDE_FILE = 'axiboard-ignore';
const BLOCK_START = "# axiboard:managed start (the project folder's local files and the repositories inside it; kept by Axiboard)";
const BLOCK_END = '# axiboard:managed end';

/** A path of the repository as a `rootglob:` pattern: its glob characters escaped. */
const rootglob = (rel: string): string => `rootglob:${rel.replace(/[\\*?[\]{}]/g, '\\$&')}`;

/** Where `name` of `dir` is, from the root of its repository, with '/'. */
const inRepo = (root: string, dir: string, name: string): string =>
  path
    .relative(fs.realpathSync(root), path.join(fs.realpathSync(dir), name))
    .split(path.sep)
    .join('/');

/** Whether Mercurial leaves the file out; null outside a repository and when hg cannot say. */
async function hgIsIgnored(dir: string, name: string): Promise<boolean | null> {
  const root = hgRootOf(dir);
  if (root === null) return null;
  const file = inRepo(root, dir, name);
  try {
    // A tracked file is committed whatever a pattern says.
    if (await readHg(['files', '--', `path:${file}`], root, { allowExitCodes: [1] })) return false;
    return !(await readHg(['debugignore', '--', file], root)).includes('is not ignored');
  } catch {
    return null;
  }
}

/** Whether every repository the folder is in leaves the file out; null outside any. */
async function isIgnored(dir: string, name: string): Promise<boolean | null> {
  const answers = [await git.isIgnored(dir, name), await hgIsIgnored(dir, name)];
  if (answers.includes(false)) return false;
  return answers.includes(true) ? true : null;
}

function textOf(file: string): FileText {
  try {
    return fileText(fs.readFileSync(file));
  } catch (err) {
    if (codeOf(err) !== 'ENOENT') throw err;
    return fileText(Buffer.alloc(0));
  }
}

/** Add the file to this clone's own ignore list. */
function hgExclude(root: string, dir: string, name: string): { pattern: string; file: string } {
  const pattern = rootglob(inRepo(root, dir, name));
  const file = path.join(root, '.hg', EXCLUDE_FILE);
  const { text, into } = textOf(file);
  if (!text.split('\n').includes(into(pattern))) fs.appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${pattern}\n`);
  const config = path.join(root, '.hg', 'hgrc');
  const before = textOf(config);
  const after = setHgrcValue(before.text, 'ui', 'ignore.axiboard', `.hg/${EXCLUDE_FILE}`);
  if (after !== before.text) fs.writeFileSync(config, before.bytes(after));
  return { pattern, file };
}

/** Whether Mercurial tracks the file: false outside a repository and when hg cannot say. */
async function hgTracks(dir: string, name: string): Promise<boolean> {
  const root = hgRootOf(dir);
  if (root === null) return false;
  try {
    return !!(await readHg(['files', '--', `path:${inRepo(root, dir, name)}`], root, { allowExitCodes: [1] }));
  } catch {
    return false;
  }
}

/** A file Axiboard made stays out of the changes of a Mercurial repository, unless it is left out already. */
async function keepOutOfHg(dir: string, name: string): Promise<void> {
  const root = hgRootOf(dir);
  if (root !== null && (await hgIsIgnored(dir, name)) === false) hgExclude(root, dir, name);
}

/** Keep a file of `dir` out of this clone's commits, in each repository the folder is in. */
async function excludeLocally(dir: string, name: string): Promise<{ pattern: string; file: string }> {
  const root = hgRootOf(dir);
  if (root === null) return git.excludeLocally(dir, name);
  const hg = hgExclude(root, dir, name);
  return (await git.isGitRepo(dir)) ? git.excludeLocally(dir, name) : hg;
}

/**
 * The managed block of a project folder's .hgignore, first in the file: `local` are its files and folders to
 * leave out, from its root. Written only when the folder is a repository of its own and the block changed; a
 * .hgignore that is a link is left alone. Returns whether it wrote.
 */
function ensureHgignore(root: string, local: readonly string[]): boolean {
  if (!isHgRoot(root)) return false;
  const file = path.join(root, '.hgignore');
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() === false) return false;
  const { text, into, bytes } = textOf(file);
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.trim() === BLOCK_START);
  const closing = lines.findIndex((line, at) => at > start && line.trim() === BLOCK_END);
  const rest = start < 0 ? text : [...lines.slice(0, start), ...lines.slice((closing < 0 ? start : closing) + 1)].join('\n');
  const block = into([BLOCK_START, ...local.map(rootglob), BLOCK_END].join('\n'));
  const tail = rest.replace(/^\n+/, '');
  const next = tail ? `${block}\n\n${tail}` : `${block}\n`;
  if (next === text) return false;
  fs.writeFileSync(file, bytes(next));
  return true;
}

export { isIgnored, excludeLocally, ensureHgignore, hgTracks, keepOutOfHg };
