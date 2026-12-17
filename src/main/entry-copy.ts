// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copying and moving a file or a folder of a project without stopping the app:
// the work runs on the file system's own threads (fs.promises), and a window
// or a terminal keeps answering while a big folder is copied.
import fs from 'fs';
import path from 'path';

const fsp = fs.promises;

// Runs one at a time per key; the last of each key's line is kept until it ends.
const lines = new Map<string, Promise<void>>();

/**
 * Run `task` after the ones given before it for the same `key` (the folder a
 * copy lands in) have ended, whether they worked or not: two copies of one
 * entry cannot pick the same free name, nor write into one folder together.
 */
export function inOrder<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (lines.get(key) ?? Promise.resolve()).then(task);
  const end = run.then(() => undefined, () => undefined);
  lines.set(key, end);
  void end.then(() => { if (lines.get(key) === end) lines.delete(key); });
  return run;
}

const TAKEN = new Set(['EEXIST', 'ERR_FS_CP_EEXIST']);

/** Whether `err` says the name was taken by someone else while the copy ran. */
const isTaken = (err: unknown): boolean => TAKEN.has(String((err as NodeJS.ErrnoException).code));

async function removeMade(target: string): Promise<void> {
  try {
    await fsp.rm(target, { recursive: true, force: true });
  } catch (err) {
    console.error(`[files] could not remove what a copy that failed had made: ${target}`, err);
  }
}

const COPY_OPTIONS = { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true } as const;

/** Copy a file or a link (as a link) to a path that is not taken; a name that someone else took meanwhile is left alone. */
async function copyLeaf(from: string, to: string): Promise<void> {
  try {
    await fsp.cp(from, to, COPY_OPTIONS);
  } catch (err) {
    if (!isTaken(err)) await removeMade(to);
    throw err;
  }
}

/**
 * Copy a file, a link (as a link) or a folder to a path that is not taken. A
 * copy that fails half way removes what it made, and only that: a folder is
 * made here, exclusively, so what is in it is known to be this copy's, and a
 * name that someone else took meanwhile is left alone. The error is the copy's.
 */
export async function copyEntry(from: string, to: string): Promise<void> {
  const stat = await fsp.lstat(from);
  if (!stat.isDirectory()) return copyLeaf(from, to);
  await fsp.mkdir(to);
  try {
    for (const child of await fsp.readdir(from)) await fsp.cp(path.join(from, child), path.join(to, child), COPY_OPTIONS);
    // The folder was made by hand, which did not copy its mode.
    await fsp.chmod(to, stat.mode & 0o7777);
  } catch (err) {
    await removeMade(to);
    throw err;
  }
}

/** Move to a path that is not taken: a rename, or, across volumes, a copy and then the removal of the original. */
export async function moveEntry(from: string, to: string): Promise<void> {
  try {
    await fsp.rename(from, to);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EXDEV') throw err;
    // Another volume: copy, then remove the original only once the copy is whole.
    await copyEntry(from, to);
    await fsp.rm(from, { recursive: true, force: true });
  }
}
