// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/detect.js — which languages a folder has, to turn their servers on when
// the folder joins a project. In a git repository the tracked files
// (`git ls-files`, which leaves out what .gitignore ignores); elsewhere a
// bounded walk that skips dependency and build folders.

import fs from 'fs';
import path from 'path';
import childProcess from 'child_process';
import { serverForFile } from './servers';

/** What a detection found, by server id. */
export interface FoundEntry {
  files: number;
  extensions: Record<string, number>;
}
export type Found = Record<string, FoundEntry>;
/** The shape of child_process.execFile the git listing needs (tests give a fake). */
export type ExecFileFn = (file: string, args: string[], options: { timeout: number; maxBuffer: number; windowsHide: boolean }, callback: (err: Error | null, stdout: string | Buffer) => void) => unknown;
export interface DetectOptions {
  run?: ExecFileFn;
}

export const MAX_FILES = 20000;
export const MAX_DIRS = 5000;
const MAX_DEPTH = 8;
const MAX_WALK_MS = 3000;
// Folders read between two turns of the event loop.
const DIRS_PER_SLICE = 50;
export const SKIP_DIRS = new Set(['.git', '.hg', 'node_modules', 'vendor', 'dist', 'build', 'out', 'target', '.venv', 'venv', '__pycache__', 'Pods', '.next', '.nuxt', '.gradle', '.idea', '.vscode', 'bin', 'obj', '.dart_tool', '_build', 'deps', '.terraform']);

/** The files git tracks in `folder` (relative paths), or null when it is not a repository. */
export function gitFiles(folder: string, { run = childProcess.execFile }: DetectOptions = {}): Promise<string[] | null> {
  return new Promise((resolve) => {
    run(
      'git',
      ['-C', folder, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      {
        timeout: 15000,
        maxBuffer: 128 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(
          String(stdout)
            .split('\0')
            .filter(Boolean)
            .slice(0, MAX_FILES * 5),
        );
      },
    );
  });
}

function readEntries(dir: string): fs.Dirent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

const walkable = (name: string): boolean => !SKIP_DIRS.has(name) && !name.startsWith('.');

/**
 * Up to MAX_FILES files under `folder`, MAX_DEPTH deep, without the folders in SKIP_DIRS. It reads at most
 * MAX_DIRS folders in MAX_WALK_MS, and lets the app run between slices of them.
 */
export async function walkFiles(folder: string, { now = Date.now }: { now?: () => number } = {}): Promise<string[]> {
  const files: string[] = [];
  const started = now();
  let dirs = 0;
  const spent = (): boolean => files.length >= MAX_FILES || dirs >= MAX_DIRS || now() - started > MAX_WALK_MS;
  const visit = async (dir: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || spent()) return;
    if (++dirs % DIRS_PER_SLICE === 0) await new Promise<void>((resolve) => setImmediate(resolve));
    for (const entry of readEntries(dir)) {
      if (files.length >= MAX_FILES) return;
      if (entry.isDirectory()) {
        if (walkable(entry.name)) await visit(path.join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        files.push(path.relative(folder, path.join(dir, entry.name)));
      }
    }
  };
  await visit(folder, 0);
  return files;
}

/** For a list of files: { [serverId]: { files, extensions: { '.ts': n, 'Dockerfile': n } } }. */
export function countLanguages(files: string[]): Found {
  const found: Found = {};
  for (const file of files) {
    if (file.split(/[\\/]/).some((part) => SKIP_DIRS.has(part))) continue;
    const match = serverForFile(file);
    if (!match) continue;
    const key = path.extname(file).toLowerCase() || path.basename(file);
    const entry = found[match.server.id] || (found[match.server.id] = { files: 0, extensions: {} });
    entry.files++;
    entry.extensions[key] = (entry.extensions[key] || 0) + 1;
  }
  return found;
}

/** The languages of `folder`: countLanguages of its files. Never throws. */
export async function detectLanguages(folder: string, options: DetectOptions = {}): Promise<Found> {
  try {
    if (!fs.statSync(folder).isDirectory()) return {};
  } catch {
    return {};
  }
  const files = (await gitFiles(folder, options)) || (await walkFiles(folder));
  return countLanguages(files);
}

/** Two detections as one: the counts added up. */
export function mergeFound(a: Found = {}, b: Found = {}): Found {
  const out = structuredClone(a);
  for (const [id, entry] of Object.entries(b)) {
    const into = out[id] || (out[id] = { files: 0, extensions: {} });
    into.files += entry.files;
    for (const [ext, n] of Object.entries(entry.extensions)) into.extensions[ext] = (into.extensions[ext] || 0) + n;
  }
  return out;
}
