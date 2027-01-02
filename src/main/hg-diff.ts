// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-diff.ts — the diffs of the working directory against its parent, written as git writes them, so the Git
// tab's own parser reads them. Mercurial has no index: the whole diff of a chosen file is its staged side, that
// of any other file its unstaged one. What `hg diff` does not show (a file not added yet, one gone from disk
// without `hg remove`) is written here.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { readHg } from './hg-exec';
import { hgStatus } from './hg-status';
import { parentCopy, pathsOf, repoPath, rootOf, withPatterns } from './hg-repo';
import { mapLimit } from './disk-usage';
import type { PorcelainChange } from './git-parse';
import type { fileDiff as gitFileDiff, sideDiff as gitSideDiff } from './git';
import type { readStagedChanges as gitStagedChanges } from './git-actions';
import { fieldsOf } from '../common/unknown-values';

const MAX_DIFF_LENGTH = 256 * 1024;
/** How much is read of a file Mercurial does not track yet. */
const MAX_NEW_BYTES = 2 * 1024 * 1024;
/** How many files are written up at the same time. */
const AT_ONCE = 4;

/** hg's binary patch of a file, as the one line git writes without --binary. */
function plainBinary(section: string): string {
  const at = section.indexOf('\nGIT binary patch\n');
  if (at === -1) return section;
  const [first = '', ...rest] = section
    .slice(0, at)
    .split('\n')
    .filter((line) => !line.startsWith('index '));
  const cut = first.lastIndexOf(' b/');
  const from = rest.some((line) => line.startsWith('new file mode ')) ? '/dev/null' : first.slice('diff --git '.length, cut);
  const to = rest.some((line) => line.startsWith('deleted file mode ')) ? '/dev/null' : first.slice(cut + 1);
  const note = `Binary files ${from} and ${to} differ`;
  return `${[first, ...rest, note].join('\n')}\n`;
}

/** A diff of several files, one text for each. */
const sectionsOf = (diff: string): string[] => diff.split(/^(?=diff --git )/m).map(plainBinary);

/** `hg diff --git` of these files, from the parent to the working directory. */
async function trackedDiff(root: string, paths: readonly string[], context: number): Promise<string> {
  const output = await withPatterns(paths, (pattern) => readHg(['diff', '--git', `--unified=${context}`, '--', pattern], root, { raw: true }));
  return sectionsOf(output).join('');
}

/** The hunk that adds or removes every line of `text`. */
function wholeHunk(text: string, sign: '+' | '-'): string[] {
  const lines = text.split('\n');
  const ended = text.endsWith('\n');
  if (ended) lines.pop();
  const range = `1,${lines.length}`;
  const header = sign === '+' ? `@@ -0,0 +${range} @@` : `@@ -${range} +0,0 @@`;
  return [header, ...lines.map((line) => sign + line), ...(ended ? [] : ['\\ No newline at end of file'])];
}

/** The diff of a file that only one side has: new (`+`) or gone (`-`). */
function wholeDiff(relative: string, sign: '+' | '-', mode: string, text: string): string {
  const head = [`diff --git a/${relative} b/${relative}`, `${sign === '+' ? 'new' : 'deleted'} file mode ${mode}`];
  const from = sign === '+' ? '/dev/null' : `a/${relative}`;
  const to = sign === '+' ? `b/${relative}` : '/dev/null';
  let body: string[] = [];
  if (text.slice(0, 8000).includes('\0')) body = [`Binary files ${from} and ${to} differ`];
  else if (text) body = [`--- ${from}`, `+++ ${to}`, ...wholeHunk(text, sign)];
  return `${[...head, ...body].join('\n')}\n`;
}

/** The mode and text of a file on disk, a link's being its target. */
async function diskFile(abs: string): Promise<{ mode: string; text: string }> {
  const stat = await fs.promises.lstat(abs);
  if (stat.isSymbolicLink()) return { mode: '120000', text: await fs.promises.readlink(abs) };
  const handle = await fs.promises.open(abs);
  try {
    const buffer = Buffer.alloc(Math.min(stat.size, MAX_NEW_BYTES));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    return { mode: stat.mode & 0o111 ? '100755' : '100644', text: buffer.toString('utf8', 0, bytesRead) };
  } finally {
    await handle.close();
  }
}

/** What `hg diff` leaves out: a file it does not track yet, or one gone from disk that it still tracks. */
async function unlistedDiff(root: string, change: PorcelainChange): Promise<string> {
  if (change.status === 'deleted') return wholeDiff(change.path, '-', '100644', await parentCopy(root, change.path));
  if (change.status !== 'added' && change.status !== 'untracked') return '';
  const { mode, text } = await diskFile(path.join(root, change.path));
  return wholeDiff(change.path, '+', mode, text);
}

/** Of a diff longer than the room hg's answer has, as one of a very large file: what had come, which is shown cut. */
function startOfLong(err: unknown): string {
  const { code, stdout } = fieldsOf(err);
  if (code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw err;
  return sectionsOf(String(stdout)).join('');
}

async function changeDiff(root: string, change: PorcelainChange): Promise<string> {
  return (await trackedDiff(root, pathsOf(change), 3).catch(startOfLong)) || (await unlistedDiff(root, change));
}

function bounded(diff: string): { diff: string; truncated: boolean } {
  if (diff.length <= MAX_DIFF_LENGTH) return { diff, truncated: false };
  return { diff: `${diff.slice(0, MAX_DIFF_LENGTH)}\n\n… diff truncated by Axiboard …\n`, truncated: true };
}

/** 40 hex digits, as git.ts's: remote-api.ts takes no other shape from a phone. */
const diffId = (diff: string): string => crypto.createHash('sha256').update(diff).digest('hex').slice(0, 40);

async function changedFile(dir: string, filePath: string): Promise<{ root: string; change: PorcelainChange }> {
  const root = rootOf(dir);
  const relative = repoPath(root, filePath);
  const change = (await hgStatus(root)).find((item) => item.path === relative);
  if (!change) throw new Error('File is not currently changed');
  return { root, change };
}

/**
 * One side of a changed file's diff, as git.ts sideDiff: a chosen file's diff is its 'staged' side and its
 * 'unstaged' one is empty, any other file the other way round.
 */
async function sideDiff(dir: string, filePath: string, side: string): ReturnType<typeof gitSideDiff> {
  if (side !== 'unstaged' && side !== 'staged') throw new Error('Unknown side of the diff');
  const { root, change } = await changedFile(dir, filePath);
  const shown = (side === 'staged') === change.staged;
  const { diff, truncated } = bounded(shown ? await changeDiff(root, change) : '');
  return { path: change.path, side, diff, truncated, diffId: diffId(diff), change };
}

/** A read-only unified diff of one currently changed file. */
async function fileDiff(dir: string, filePath: string): ReturnType<typeof gitFileDiff> {
  const { root, change } = await changedFile(dir, filePath);
  return { path: change.path, ...bounded(await changeDiff(root, change)) };
}

// --- Reading what is chosen ------------------------------------------------

/** The diffs of the chosen files that hg has one for, by their first line; null when too long to read. */
async function chosenSections(root: string, changes: readonly PorcelainChange[]): Promise<Map<string, string> | null> {
  try {
    const sections = sectionsOf(await trackedDiff(root, changes.flatMap(pathsOf), 0));
    return new Map(sections.map((section) => [section.slice(0, section.indexOf('\n')), section]));
  } catch (err) {
    if (fieldsOf(err).code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw err;
    return null;
  }
}

const STATUS_LETTERS: Partial<Record<PorcelainChange['status'], string>> = { added: 'A', deleted: 'D' };

/** `git diff --name-status -z` of one change. */
function nameStatusOf(change: PorcelainChange): string {
  if (change.status === 'renamed') return `R100\0${pathsOf(change).join('\0')}\0`;
  return `${STATUS_LETTERS[change.status] ?? 'M'}\0${change.path}\0`;
}

/** The lines a file's diff adds and removes, as `git diff --numstat` counts them. */
function lineCounts(section: string): string {
  let inHunk = false;
  let added = 0;
  let deleted = 0;
  for (const line of section.split('\n')) {
    if (line.startsWith('Binary files ')) return '-\t-';
    if (line.startsWith('@@')) inHunk = true;
    else if (inHunk && line.startsWith('+')) added += 1;
    else if (inHunk && line.startsWith('-')) deleted += 1;
  }
  return `${added}\t${deleted}`;
}

/** `git diff --numstat -z` of one change. */
function numstatOf(change: PorcelainChange, section: string): string {
  const name = change.status === 'renamed' ? ['', ...pathsOf(change)].join('\0') : change.path;
  return `${lineCounts(section)}\t${name}\0`;
}

/**
 * The chosen files as the commit message generator reads them (commit-message.ts), in the records of git's
 * name-status and numstat; the diff text is '' when it is too long to read. Reads only.
 */
async function readStagedChanges(dir: string): ReturnType<typeof gitStagedChanges> {
  const root = rootOf(dir);
  const chosen = (await hgStatus(root)).filter((change) => change.staged);
  if (!chosen.length) return { nameStatus: '', numstat: '', diff: '' };
  const sections = await chosenSections(root, chosen);
  const files = await mapLimit(chosen, AT_ONCE, async (change) => ({
    change,
    diff: sections?.get(`diff --git a/${change.oldPath ?? change.path} b/${change.path}`) ?? (await unlistedDiff(root, change)),
  }));
  return {
    nameStatus: chosen.map(nameStatusOf).join(''),
    numstat: files.map(({ change, diff }) => numstatOf(change, diff)).join(''),
    diff: sections ? files.map((file) => file.diff).join('') : '',
  };
}

export { sideDiff, fileDiff, readStagedChanges };
