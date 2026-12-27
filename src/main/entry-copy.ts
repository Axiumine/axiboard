// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copying and moving a file or a folder of a project without stopping the app:
// the work runs on the file system's own threads (fs.promises), and a window
// or a terminal keeps answering while a big folder is copied.
import fs from 'fs';
import path from 'path';
import { codeOf } from '../common/unknown-values';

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
  const end = run.then(
    () => undefined,
    () => undefined,
  );
  lines.set(key, end);
  void end.then(() => {
    if (lines.get(key) === end) lines.delete(key);
  });
  return run;
}

/** What a copy has made so far, in the order it made it: a folder has the mode of the original, which is put on it at the end. */
type Made = Array<{ path: string; mode: number | null }>;

/**
 * Copy one entry, and what is in it, to a path that is not taken. Every name is
 * made exclusively (a folder with mkdir, a file with COPYFILE_EXCL, a link with
 * symlink): whatever is at the path already, a file, a folder or a link that
 * leads nowhere, the copy stops there with that error and writes nothing to it.
 */
async function copyInto(from: string, to: string, made: Made): Promise<void> {
  const stat = await fsp.lstat(from);
  if (stat.isDirectory()) {
    await fsp.mkdir(to);
    made.push({ path: to, mode: stat.mode & 0o7777 });
    for (const child of await fsp.readdir(from)) await copyInto(path.join(from, child), path.join(to, child), made);
  } else if (stat.isSymbolicLink()) {
    await fsp.symlink(await fsp.readlink(from), to);
    made.push({ path: to, mode: null });
  } else if (stat.isFile()) {
    await fsp.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    made.push({ path: to, mode: null });
  } else {
    throw Object.assign(new Error(`Cannot copy ${from}: it is not a file, a folder or a link`), { code: 'ERR_UNSUPPORTED_ENTRY' });
  }
}

/**
 * Take away what a copy that failed had made, the last made first, so that a
 * folder goes after what was made in it. Only what the copy itself made is
 * touched, and a folder is taken only while it is empty: what someone else put
 * in it, or in its place, stays, and is told.
 */
async function removeMade(made: Made): Promise<void> {
  for (const { path: at, mode } of [...made].reverse()) {
    try {
      await (mode === null ? fsp.unlink(at) : fsp.rmdir(at));
    } catch (err) {
      console.error(`[files] could not remove what a copy that failed had made: ${at}`, err);
    }
  }
}

/**
 * Copy a file, a link (as a link) or a folder to a path that is not taken. A
 * copy that fails half way removes what it made, and only that, one name after
 * the other: a name that someone else took meanwhile, with what is in it, is
 * left alone. The error is the copy's.
 */
export async function copyEntry(from: string, to: string): Promise<void> {
  const made: Made = [];
  try {
    await copyInto(from, to, made);
    // Made by hand, a folder did not get the mode of the original, and one that cannot be written to had to wait for its files.
    for (const { path: folder, mode } of [...made].reverse()) if (mode !== null) await fsp.chmod(folder, mode);
  } catch (err) {
    await removeMade(made);
    throw err;
  }
}

/** Move to a path that is not taken: a rename, or, across volumes, a copy and then the removal of the original. */
export async function moveEntry(from: string, to: string): Promise<void> {
  try {
    await fsp.rename(from, to);
  } catch (err) {
    if (codeOf(err) !== 'EXDEV') throw err;
    // Another volume: copy, then remove the original only once the copy is whole.
    await copyEntry(from, to);
    await fsp.rm(from, { recursive: true, force: true });
  }
}
