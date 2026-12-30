// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// file-name-search.js — the files a session names without their whole path:
// `ChatView.tsx`, `components/ChatView.tsx`, `chat/MessageRows.tsx:42`.
//
// Terminal links and a phone's locate-file try a path as it is written first
// (absolute, or from the session's folder). When nothing is there, they look
// here: the files of the project's folders whose path ends with what was
// written, at a folder boundary (`View.tsx` does not find `ChatView.tsx`).
//
// Which files: in a Git checkout, the ones Git knows plus the untracked ones it
// does not ignore (git ls-files), so build output and node_modules stay out;
// elsewhere, a walk that leaves out the folders a code editor leaves out and
// stops at MAX_FILES. Each folder's list is kept for LIST_TTL_MS, so hovering
// a terminal line after another does not list the folder again.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GIT_READ_TIMEOUT_MS, didNotAnswer, execGit } from './git-exec';
import { readHg } from './hg-exec';
import { hgRootOf } from './hg-status';
import { outsideToolFolders } from './search-ignored';
import { isList } from '../common/unknown-values';
import { present } from '../common/present';

/** A file found by name: its path, the folder it was found in, and its path from that folder. */
export interface FileNameMatch {
  filePath: string;
  folder: string;
  relativePath: string;
}

const MAX_FILES = 100000;
const WALK_BUDGET_MS = 1500;
const LIST_TTL_MS = 30000;
const MAX_CACHED_FOLDERS = 64;
export const MAX_MATCHES = 20;
// Left out of a folder that is not a Git checkout.
const SKIPPED_NAMES = new Set(['.git', '.svn', '.hg', 'CVS', 'node_modules', 'bower_components', '.DS_Store', '.next', '.expo', '.gradle', '.cache', 'Pods', 'DerivedData', '__pycache__', '.venv', 'venv']);

const lists = new Map<string, { at: number; promise: Promise<string[]> }>();

/** What git lists, nothing when it did not answer in time (a walk would wait on the same folder), null when it cannot list. */
function gitFiles(folder: string, which: string[]): Promise<string[] | null> {
  return new Promise<string[] | null>((resolve) => {
    // Somebody waits for the file a link names: no longer than for a quick read, though the list can be long.
    execGit(
      ['ls-files', '-z', ...which, '--exclude-standard'],
      folder,
      (err, stdout) => {
        if (!err) resolve([...new Set(stdout.split('\0').filter(Boolean))]);
        else resolve(didNotAnswer(err) ? [] : null);
      },
      { maxBuffer: 256 * 1024 * 1024, readTimeoutMs: GIT_READ_TIMEOUT_MS },
    );
  });
}

/** What Mercurial lists of a folder of one of its repositories; null outside one and when hg cannot list. */
async function hgFiles(folder: string, which: string[]): Promise<string[] | null> {
  if (hgRootOf(folder) === null) return null;
  try {
    const listed = await readHg(['status', ...which, '--no-status', '--print0', '.'], folder, { timeoutMs: GIT_READ_TIMEOUT_MS });
    return listed
      .split('\0')
      .filter(Boolean)
      .map((file) => file.split(path.sep).join('/'));
  } catch {
    return null;
  }
}

/** Git's list, else Mercurial's; `ignored` asks for what they leave out. */
async function listedFiles(folder: string, ignored: boolean): Promise<string[] | null> {
  const git = await gitFiles(folder, ignored ? ['--others', '--ignored'] : ['--cached', '--others']);
  return git ?? (await hgFiles(folder, ignored ? ['--ignored'] : ['--modified', '--added', '--clean', '--unknown']));
}

/** The entries of a folder; none for one that cannot be read. */
async function entriesOf(folder: string): Promise<fs.Dirent[]> {
  try {
    return await fs.promises.readdir(folder, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function walkFiles(folder: string): Promise<string[]> {
  const out: string[] = [];
  const queue = [''];
  const deadline = Date.now() + WALK_BUDGET_MS;
  while (queue.length && out.length < MAX_FILES && Date.now() < deadline) {
    const rel = String(queue.shift());
    for (const entry of await entriesOf(path.join(folder, rel))) {
      if (SKIPPED_NAMES.has(entry.name)) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      // Links to folders are not followed (a link to a parent would never end).
      if (entry.isDirectory()) queue.push(child);
      else if (entry.isFile() || entry.isSymbolicLink()) out.push(child);
    }
  }
  return out;
}

/** The folder's files, relative with '/' separators, read now; with `ignored`, the ones Git ignores too, but not what tools download or build. */
export async function readFolderFiles(folder: string, { ignored = false }: { ignored?: boolean } = {}): Promise<string[]> {
  const [known, more] = await Promise.all([listedFiles(folder, false), ignored ? listedFiles(folder, true) : null]);
  const files = known ? known.concat(outsideToolFolders(more)) : await walkFiles(folder);
  // A path that ends with a slash is a repository inside this one.
  return files.filter((rel) => !rel.endsWith('/') && !rel.split('/').some((part) => SKIPPED_NAMES.has(part))).slice(0, MAX_FILES);
}

/** The folder's files, relative with '/' separators; cached for a while. */
function folderFiles(folder: string, now: number = Date.now()): Promise<string[]> {
  const cached = lists.get(folder);
  if (cached && now - cached.at < LIST_TTL_MS) return cached.promise;
  const promise = readFolderFiles(folder).catch(() => []);
  lists.delete(folder);
  lists.set(folder, { at: now, promise });
  if (lists.size > MAX_CACHED_FOLDERS) lists.delete(String(lists.keys().next().value));
  return promise;
}

/** A path without the "./" and "../" it starts with. */
function withoutLeadingDots(value: string): string {
  let rest = value;
  while (/^\.\.?\//.test(rest)) rest = rest.replace(/^\.\.?\//, '');
  return rest;
}

/**
 * What a reference asks for, as a relative path with '/' separators: no
 * leading ./ or ../, nothing absolute, no ~. Null when it cannot name a file
 * of a project ("", "..", "/etc/hosts", "~/x", "a//b").
 */
export function wantedSuffix(reference: unknown): string | null {
  if (typeof reference !== 'string') return null;
  let value = reference.trim().replace(/\\/g, '/');
  // eslint-disable-next-line no-control-regex -- the control characters no file name is written with are what is looked for
  if (!value || value.length > 1024 || /[\x00-\x1f\x7f]/.test(value)) return null;
  if (value.startsWith('/') || value.startsWith('~') || /^[a-z][a-z\d+.-]*:/i.test(value)) return null;
  value = withoutLeadingDots(value);
  const parts = value.split('/');
  if (!value || parts.some((part) => !part || part === '.' || part === '..')) return null;
  return value;
}

/** The folders worth listing: absolute, each once, and none the home folder or a disk. */
function searchable(folders: unknown[]): string[] {
  const home = os.homedir();
  const usable: string[] = [];
  for (const folder of folders) {
    if (typeof folder !== 'string' || !path.isAbsolute(folder) || usable.includes(folder)) continue;
    // The home folder or the disk would take ages to list, and is no project.
    const resolved = path.resolve(folder);
    if (resolved === home || resolved === path.parse(resolved).root) continue;
    usable.push(folder);
  }
  return usable;
}

/** The files of a list whose path ends with `wanted`, the shallower ones first. */
function endingWith(files: string[], wanted: string): string[] {
  return files.filter((rel) => rel === wanted || rel.endsWith(`/${wanted}`)).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

/** The real path of a file; null for what is none: gone, or a folder. */
async function realFile(filePath: string): Promise<string | null> {
  try {
    if (!(await fs.promises.stat(filePath)).isFile()) return null;
    return await fs.promises.realpath(filePath);
  } catch {
    return null;
  }
}

/**
 * The files under `folders` (absolute, searched in this order) whose path
 * ends with `reference`: [{ filePath, folder, relativePath }], the ones in
 * the first folders first, then the shallower ones, at most MAX_MATCHES. A
 * file reached from two folders (one inside the other) is listed once.
 */
export async function findFilesByName(reference: unknown, folders: unknown): Promise<FileNameMatch[]> {
  const wanted = wantedSuffix(reference);
  if (!wanted || !isList(folders)) return [];
  const usable = searchable(folders);
  const listed = await Promise.all(usable.map((folder) => folderFiles(folder)));
  const seen = new Set();
  const found: FileNameMatch[] = [];
  for (const [i, folder] of usable.entries()) {
    for (const rel of endingWith(present(listed[i], 'file list'), wanted)) {
      const filePath = path.join(folder, ...rel.split('/'));
      const real = await realFile(filePath);
      if (real === null || seen.has(real)) continue;
      seen.add(real);
      found.push({ filePath, folder, relativePath: rel });
      if (found.length >= MAX_MATCHES) return found;
    }
  }
  return found;
}

/**
 * Forget the cached lists (tests, or after files were created).
 * @public The tests empty the cache with it through require(), which Knip does not follow.
 */
export function clearFileNameCache(): void {
  lists.clear();
}
