// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Timeline of a file in the Files tab: the commits that changed it,
// newest first, following renames, and the file before and after each one.
// Every path comes in relative to a folder Axiboard shows (a project root
// or an attached folder) and is checked to stay inside it; git runs in the
// repository that holds the file, which may be that folder or one above it.

import fs from 'fs';
import path from 'path';
import * as git from './git';
import { getHgFileAtCommit, getHgFileTimeline, getHgFileTimelineDiff } from './hg-file-timeline';
import { resolveProjectEntry } from './project-files';
import { messageOf } from '../common/unknown-values';
import { present } from '../common/present';

interface Location {
  repoRoot: string;
  repoPath: string;
  isDirectory: boolean;
}

export interface TimelineEntry {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string | undefined;
  authorEmail: string | undefined;
  date: number;
  subject: string;
  status: string;
  path: string | null;
  oldPath: string | null;
}

export type FileTimeline = { ok: true; repoRoot: null; entries: TimelineEntry[] } | { ok: true; repoRoot: string; repoPath: string; isDirectory: boolean; uncommitted: boolean; entries: TimelineEntry[] };

const MAX_ENTRIES = 200;
const HASH = /^[0-9a-f]{7,64}$/i;
// Fields of one commit; a record starts with RS so the --name-status lines that follow stay with it.
const FORMAT = '%x1e%H%x00%P%x00%an%x00%ae%x00%at%x00%s';

/** The repository that holds a file or folder inside `projectPath`, and its path there. */
async function locate(projectPath: string, relativePath: string): Promise<Location | null> {
  const { resolved } = resolveProjectEntry(projectPath, relativePath);
  const stat = fs.statSync(resolved);
  const dir = stat.isDirectory() ? resolved : path.dirname(resolved);
  if (!(await git.isGitRepo(dir))) return null;
  const top = fs.realpathSync(await git.repoRoot(dir));
  const repoPath = git.toGitPath(path.relative(top, resolved));
  return { repoRoot: top, repoPath, isDirectory: stat.isDirectory() };
}

/**
 * What --name-status says of a commit, in the lines after its first: with --follow it lists the file once, under its
 * name there ("M\tpath", "A\tpath" or "R100\told\tnew").
 */
function changeOf(lines: string[]): Pick<TimelineEntry, 'status' | 'path' | 'oldPath'> {
  const line = lines.find((l) => l.trim());
  if (line === undefined) return { status: 'M', path: null, oldPath: null };
  const fields = line.split('\t');
  const status = present(fields[0], 'status field')[0] || 'M';
  if ((status === 'R' || status === 'C') && fields.length >= 3) return { status, path: present(fields[2], 'new path'), oldPath: present(fields[1], 'old path') };
  return { status, path: fields[1] || null, oldPath: null };
}

export function parseLog(output: string): TimelineEntry[] {
  const entries: TimelineEntry[] = [];
  for (const record of output.split('\x1e')) {
    if (!record.trim()) continue;
    const [head, ...rest] = record.split('\n');
    const [first, parents, authorName, authorEmail, at, ...subject] = present(head, 'first line').split('\x00');
    const hash = present(first, 'hash');
    if (!HASH.test(hash)) continue;
    entries.push({
      hash,
      shortHash: hash.slice(0, 7),
      parents: parents ? parents.split(' ').filter(Boolean) : [],
      authorName,
      authorEmail,
      date: Number(at) * 1000,
      subject: subject.join('\x00'),
      ...changeOf(rest),
    });
  }
  return entries;
}

/**
 * { ok, repoRoot, repoPath, uncommitted, entries } for a file or folder, or
 * { ok: true, repoRoot: null } outside a repository. Folders are listed
 * without following renames, which git only does for one file.
 */
export async function getFileTimeline(projectPath: string, relativePath: string): Promise<FileTimeline> {
  const where = await locate(projectPath, relativePath);
  // Outside Git the file may be in a Mercurial repository.
  if (!where) return getHgFileTimeline(projectPath, relativePath);
  const { repoRoot, repoPath, isDirectory } = where;
  const args = ['--no-optional-locks', 'log', `--max-count=${MAX_ENTRIES}`, '--no-color', `--format=${FORMAT}`, '--name-status', '-M'];
  if (!isDirectory) args.push('--follow');
  args.push('--', repoPath || '.');
  let output = '';
  try {
    output = await git.run(args, repoRoot);
  } catch (err: unknown) {
    // A repository without commits has no history yet.
    if (!/does not have any commits|bad default revision|unknown revision/i.test(messageOf(err))) throw err;
  }
  const entries = parseLog(output);
  // Folders get every file of theirs in --name-status; keep the folder as the path.
  if (isDirectory)
    for (const entry of entries) {
      entry.path = repoPath;
      entry.oldPath = null;
    }
  const status = await git.run(['--no-optional-locks', 'status', '--porcelain', '--untracked-files=all', '--', repoPath || '.'], repoRoot).catch(() => '');
  return { ok: true, repoRoot, repoPath, isDirectory, uncommitted: !!status.trim(), entries };
}

function checkRepoPath(repoRoot: string, value: unknown): string {
  if (typeof value !== 'string' || !value || value.includes('\0')) throw new Error('Invalid path');
  return git.safeRelativePath(repoRoot, value).relative;
}

/** The names of a file in one commit of its timeline: its name there, and the one before a rename. */
export interface TimelineNames {
  repoPath: string | undefined;
  oldPath: string | undefined;
}

/** The working copy of `file`; empty when there is none. */
function workingContent(repoRoot: string, file: string): string {
  let content = '';
  try {
    content = fs.readFileSync(path.join(repoRoot, file), 'utf8');
  } catch {
    // Deleted, or not a file: there is no working copy to show.
  }
  return content;
}

/**
 * The file before and after one commit of its timeline (`hash` null: the
 * working copy against HEAD). `repoPath` is its name in that commit and
 * `oldPath` the name it had before, for a rename.
 */
export async function getFileTimelineDiff(projectPath: string, relativePath: string, hash: string | null | undefined, { repoPath, oldPath }: TimelineNames = { repoPath: undefined, oldPath: undefined }): Promise<{ ok: true; oldContent: string; newContent: string; path: string }> {
  const where = await locate(projectPath, relativePath);
  if (!where) return getHgFileTimelineDiff(projectPath, relativePath, hash, { repoPath, oldPath });
  const { repoRoot } = where;
  const current = checkRepoPath(repoRoot, repoPath || where.repoPath);
  const before = oldPath ? checkRepoPath(repoRoot, oldPath) : current;
  const show = (rev: string, file: string): Promise<string> => git.blobAtRevision(repoRoot, rev, file).catch(() => '');
  if (hash === null || hash === undefined) {
    const newContent = workingContent(repoRoot, current);
    return { ok: true, oldContent: await show('HEAD', current), newContent, path: git.toGitPath(current) };
  }
  if (typeof hash !== 'string' || !HASH.test(hash)) throw new Error('Invalid commit');
  const parents = (await git.run(['--no-optional-locks', 'rev-list', '--parents', '-n', '1', hash], repoRoot)).split(' ').slice(1);
  return {
    ok: true,
    oldContent: parents.length ? await show(present(parents[0], 'parent'), before) : '',
    newContent: await show(hash, current),
    path: git.toGitPath(current),
  };
}

/** The file as it was in one commit. */
export async function getFileAtCommit(projectPath: string, relativePath: string, hash: unknown, repoPath?: string): Promise<{ ok: true; content: string; path: string }> {
  const where = await locate(projectPath, relativePath);
  if (!where) return getHgFileAtCommit(projectPath, relativePath, hash, repoPath);
  if (typeof hash !== 'string' || !HASH.test(hash)) throw new Error('Invalid commit');
  const file = checkRepoPath(where.repoRoot, repoPath || where.repoPath);
  return { ok: true, content: await git.blobAtRevision(where.repoRoot, hash, file), path: git.toGitPath(file) };
}
