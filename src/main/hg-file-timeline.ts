// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Timeline of a file in a Mercurial repository (file-timeline.ts hands it here when there is no Git one),
// with the same answers.

import fs from 'fs';
import path from 'path';
import { readHg } from './hg-exec';
import { hgRootOf } from './hg-status';
import { resolveProjectEntry } from './project-files';
import type { FileTimeline, TimelineEntry } from './file-timeline';

const MAX_ENTRIES = 200;
const HASH = /^[0-9a-f]{7,64}$/i;
const NO_NODE = /^0+$/;
// Fields are ended by NUL, records by RS; in the lists \x01 ends a name and \x02 parts a copy from its source.
const TEMPLATE = '{node}\\0{p1node} {p2node}\\0{author|person}\\0{author|email}\\0{date|hgdate}\\0' + '{file_adds % "{file}\\x01"}\\0{file_dels % "{file}\\x01"}\\0{file_copies % "{name}\\x02{source}\\x01"}\\0{desc|firstline}\\x1e';

interface Location {
  root: string;
  repoPath: string;
  isDirectory: boolean;
}

/** The Mercurial repository that holds a file or folder inside `projectPath`, and its path there. */
function locate(projectPath: string, relativePath: string): Location | null {
  const { resolved } = resolveProjectEntry(projectPath, relativePath);
  const isDirectory = fs.statSync(resolved).isDirectory();
  const root = hgRootOf(isDirectory ? resolved : path.dirname(resolved));
  if (root === null) return null;
  return { root, repoPath: path.relative(fs.realpathSync(root), resolved).split(path.sep).join('/'), isDirectory };
}

const literal = (repoPath: string): string => `path:${repoPath || '.'}`;
const listOf = (field: string): string[] => field.split('\x01').filter(Boolean);

interface Commit {
  entry: TimelineEntry;
  adds: string[];
  dels: string[];
  copies: Map<string, string>;
}

function parseCommit(record: string): Commit {
  const [hash = '', parents = '', authorName, authorEmail, date = '', adds = '', dels = '', copies = '', subject = ''] = record.split('\0');
  const entry: TimelineEntry = {
    hash,
    shortHash: hash.slice(0, 12),
    parents: parents.split(' ').filter((parent) => parent && !NO_NODE.test(parent)),
    authorName,
    authorEmail,
    date: Number(date.split(' ')[0]) * 1000,
    subject,
    status: 'M',
    path: null,
    oldPath: null,
  };
  const pairs = listOf(copies).map((pair): [string, string] => {
    const [name = '', source = ''] = pair.split('\x02');
    return [name, source];
  });
  return { entry, adds: listOf(adds), dels: listOf(dels), copies: new Map(pairs) };
}

/** What a commit did to the file that is called `name` there; answers with its name before it. */
function follow(commit: Commit, name: string): string {
  const source = commit.copies.get(name);
  commit.entry.path = name;
  if (source !== undefined) {
    commit.entry.status = commit.dels.includes(source) ? 'R' : 'C';
    commit.entry.oldPath = source;
    return source;
  }
  if (commit.adds.includes(name)) commit.entry.status = 'A';
  else if (commit.dels.includes(name)) commit.entry.status = 'D';
  return name;
}

/** The commits, newest first; a folder keeps its own path, a file the name it has in each. */
function entriesOf(output: string, where: Location): TimelineEntry[] {
  const commits = output.split('\x1e').filter(Boolean).map(parseCommit);
  let name = where.repoPath;
  for (const commit of commits) {
    if (where.isDirectory) commit.entry.path = where.repoPath;
    else name = follow(commit, name);
  }
  return commits.map((commit) => commit.entry);
}

async function getHgFileTimeline(projectPath: string, relativePath: string): Promise<FileTimeline> {
  const where = locate(projectPath, relativePath);
  if (!where) return { ok: true, repoRoot: null, entries: [] };
  const { root, repoPath, isDirectory } = where;
  const following = isDirectory ? [] : ['--follow'];
  const file = literal(repoPath);
  const [log, status] = await Promise.all([
    // A file not committed yet has no history: hg refuses to follow it.
    readHg(['log', ...following, `--limit=${MAX_ENTRIES}`, `--template=${TEMPLATE}`, '--', file], root, { raw: true }).catch(async (err: unknown) => {
      if (await readHg(['files', '--rev=.', '--', file], root, { allowExitCodes: [1] })) throw err;
      return '';
    }),
    readHg(['status', '--', file], root),
  ]);
  return { ok: true, repoRoot: root, repoPath, isDirectory, uncommitted: !!status, entries: entriesOf(log, where) };
}

/** A path of the page, inside the repository. */
function inRepo(root: string, value: string): string {
  const relative = path.relative(root, path.resolve(root, value));
  if (value.includes('\0') || !relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid path');
  return relative.split(path.sep).join('/');
}

/** A file as a commit has it; '' when it has none. */
const show = (root: string, rev: string, file: string): Promise<string> => readHg(['cat', `--rev=${rev}`, '--', literal(file)], root, { raw: true }).catch(() => '');

function committed(projectPath: string, relativePath: string): Location {
  const where = locate(projectPath, relativePath);
  if (!where) throw new Error('This file is not in a Git repository'); // Nor in Mercurial's: the message of the Git path, as before
  return where;
}

interface DiffNames {
  repoPath: string | undefined;
  oldPath: string | undefined;
}

async function getHgFileTimelineDiff(projectPath: string, relativePath: string, hash: string | null | undefined, names: DiffNames): Promise<{ ok: true; oldContent: string; newContent: string; path: string }> {
  const where = committed(projectPath, relativePath);
  const current = inRepo(where.root, names.repoPath || where.repoPath);
  const before = names.oldPath ? inRepo(where.root, names.oldPath) : current;
  if (hash === null || hash === undefined) {
    let newContent = '';
    try {
      newContent = fs.readFileSync(path.join(where.root, current), 'utf8');
    } catch {
      /* gone from disk */
    }
    return { ok: true, oldContent: await show(where.root, '.', current), newContent, path: current };
  }
  if (!HASH.test(hash)) throw new Error('Invalid commit');
  const [oldContent, newContent] = await Promise.all([show(where.root, `p1(${hash})`, before), show(where.root, hash, current)]);
  return { ok: true, oldContent, newContent, path: current };
}

async function getHgFileAtCommit(projectPath: string, relativePath: string, hash: unknown, repoPath?: string): Promise<{ ok: true; content: string; path: string }> {
  const where = committed(projectPath, relativePath);
  if (typeof hash !== 'string' || !HASH.test(hash)) throw new Error('Invalid commit');
  const file = inRepo(where.root, repoPath || where.repoPath);
  return { ok: true, content: await readHg(['cat', `--rev=${hash}`, '--', literal(file)], where.root, { raw: true }), path: file };
}

export { getHgFileTimeline, getHgFileTimelineDiff, getHgFileAtCommit };
