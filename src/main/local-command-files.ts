// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the scans of the user's own commands read the disk, for Claude Code, Codex and OpenCode alike: a file that
// cannot be read is as one that is not there. And which folders of a session hold a project's own, from the `.git`
// entries alone.

import fs from 'fs';
import path from 'path';
import { present } from '../common/present';
import type { FsImpl } from './claude-local-commands-types';

const HEAD_BYTES = 16 * 1024;

function readHead(file: string, fsImpl: FsImpl): string | null {
  let fd: number | undefined;
  try {
    fd = fsImpl.openSync(file, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const read = fsImpl.readSync(fd, buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, read);
  } catch {
    return null;
  } finally {
    if (fd !== undefined)
      try {
        fsImpl.closeSync(fd);
      } catch {
        // What was read is still good.
      }
  }
}

/** What a JSON file holds, whatever that is; null when it cannot be read or parsed. */
function readJson(file: string, fsImpl: FsImpl): unknown {
  try {
    return JSON.parse(fsImpl.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function listDir(dir: string, fsImpl: FsImpl): fs.Dirent[] {
  try {
    return fsImpl.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function isDir(p: string, fsImpl: FsImpl): boolean {
  try {
    return fsImpl.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** What stands at `file`, or null when nothing can be read there. */
function statOf(file: string, fsImpl: FsImpl): fs.Stats | null {
  try {
    return fsImpl.statSync(file);
  } catch {
    return null;
  }
}

/** The main checkout's root, when the `.git` file in `at` is a linked worktree's; null for any other. */
function mainRootOf(at: string, fsImpl: FsImpl): string | null {
  const m = /gitdir:\s*(.+)/.exec(readHead(path.join(at, '.git'), fsImpl) || '');
  const gitdir = m ? path.resolve(at, present(m[1], 'gitdir').trim()) : '';
  const w = gitdir.split(/[\\/]\.git[\\/]worktrees[\\/]/);
  return w.length > 1 ? present(w[0], 'main root') : null;
}

/**
 * Where a folder sits in git, from the `.git` entries alone: the repository's
 * root (or the linked worktree's), and for a linked worktree the main
 * checkout's root.
 */
function repoOf(dir: string, fsImpl: FsImpl = fs): { root: string | null; mainRoot: string | null } {
  let at = path.resolve(dir);
  for (;;) {
    const stat = statOf(path.join(at, '.git'), fsImpl);
    if (stat?.isDirectory()) return { root: at, mainRoot: null };
    if (stat?.isFile()) return { root: at, mainRoot: mainRootOf(at, fsImpl) };
    const parent = path.dirname(at);
    if (parent === at) return { root: null, mainRoot: null };
    at = parent;
  }
}

/** `start` and each parent of it up to `root`, which is `start` or one of them; `start` alone when there is no root. */
function climbTo(start: string, root: string | null): string[] {
  const dirs = [start];
  let at = start;
  while (root && at !== root) {
    at = path.dirname(at);
    dirs.push(at);
  }
  return dirs;
}

/**
 * The project folders whose .claude/ load: the session's and each parent up
 * to the repository's root; with `mainFallback`, a linked worktree without
 * .claude/skills of its own adds the main checkout (Claude Code's rule).
 */
function projectDirs(cwd: string | null | undefined, fsImpl: FsImpl, { mainFallback = true }: { mainFallback?: boolean } = {}): string[] {
  if (!cwd) return [];
  const start = path.resolve(cwd);
  const { root, mainRoot } = repoOf(start, fsImpl);
  const dirs = climbTo(start, root);
  // A linked worktree without skills of its own loads the main checkout's.
  if (mainFallback && root && mainRoot && !isDir(path.join(root, '.claude', 'skills'), fsImpl)) dirs.push(mainRoot);
  return dirs;
}

export { readHead, readJson, listDir, isDir, repoOf, projectDirs };
