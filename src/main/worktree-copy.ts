// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copying what a fresh checkout lacks (.env, local config) from the main worktree into a new one.

import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';
import { byText, withoutTrailing } from './worktree-text';
import { given, isDirectory } from './worktree-state';

const COPY_SKIP_DIRS = new Set(['.git', 'node_modules', '.venv', 'venv', 'vendor', 'dist', 'build']);
const COPY_MAX_ENTRIES = 50000;

interface Copy {
  source: string;
  target: string;
  patterns: string[];
  ignores: string[];
  copied: string[];
  skipped: string[];
}

function ensureParentDirs(target: string, name: string): void {
  let parent = target;
  for (const part of name.split('/').slice(0, -1)) {
    parent = path.join(parent, part);
    try {
      fs.mkdirSync(parent);
    } catch (err) {
      if (codeOf(err) !== 'EEXIST') throw err;
    }
    const stat = fs.lstatSync(parent);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Unsafe destination directory');
  }
}

function isSymlink(p: string): boolean {
  try {
    return fs.lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

function matchesAny(relative: string, patterns: string[]): boolean {
  return patterns.some((pattern) => path.posix.matchesGlob(relative, withoutTrailing(pattern, '/')));
}

/** One file, link or whole folder, into the new worktree. */
function place(job: Copy, entry: fs.Dirent, relative: string): void {
  const from = path.join(job.source, ...relative.split('/'));
  const to = path.join(job.target, ...relative.split('/'));
  ensureParentDirs(job.target, relative);
  if (entry.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(from), to);
  else if (entry.isDirectory()) {
    // The ignores apply inside a folder copied whole too.
    const filter = (src: string) => !matchesAny(path.relative(job.source, src).split(path.sep).join('/'), job.ignores);
    fs.cpSync(from, to, { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true, filter });
  } else {
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(to, fs.statSync(from).mode & 0o777);
  }
}

/** Copy a matching entry, unless something is there already: noted as copied or skipped. */
function copyEntry(job: Copy, entry: fs.Dirent, relative: string): void {
  const to = path.join(job.target, ...relative.split('/'));
  if (fs.existsSync(to) || isSymlink(to)) {
    job.skipped.push(relative);
    return;
  }
  try {
    place(job, entry, relative);
    job.copied.push(relative);
  } catch (err) {
    given.log.error?.(`[worktrees] could not copy ${relative} into ${job.target}`, err);
    job.skipped.push(relative);
  }
}

const isCopyable = (entry: fs.Dirent): boolean => entry.isDirectory() || entry.isSymbolicLink() || entry.isFile();

/** Copy the entry when the patterns match it; else, for a folder to look into, queue it. */
function visitEntry(job: Copy, entry: fs.Dirent, relativeDir: string, pending: string[]): void {
  if (entry.name === '.git') return;
  const relative = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
  if (matchesAny(relative, job.ignores)) return;
  if (matchesAny(relative, job.patterns) && isCopyable(entry)) copyEntry(job, entry, relative);
  else if (entry.isDirectory() && !COPY_SKIP_DIRS.has(entry.name)) pending.push(relative);
}

function entriesOf(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/**
 * Copy what the patterns match from the main worktree into a new one: files
 * git does not check out (.env, local config). A matching directory is copied
 * whole, minus what the ignores match. Nothing that already exists in the new
 * worktree is overwritten, and links are copied as links, never followed.
 */
export function copyMatchingFiles(source: string, target: string, patterns: string[], ignores: string[] = []): { copied: string[]; skipped: string[] } {
  const job: Copy = { source, target, patterns, ignores, copied: [], skipped: [] };
  const { copied, skipped } = job;
  if (!patterns.length || !isDirectory(source)) return { copied, skipped };
  const pending: string[] = [''];
  let seen = 0;
  while (pending.length && seen < COPY_MAX_ENTRIES) {
    const relativeDir = String(pending.pop());
    for (const entry of entriesOf(path.join(source, relativeDir))) {
      seen += 1;
      visitEntry(job, entry, relativeDir, pending);
    }
  }
  copied.sort(byText);
  return { copied, skipped };
}
