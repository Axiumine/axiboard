// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// `shell.trashItem`, as the freedesktop.org Trash specification has it: the trash of the home folder, or the one at the top
// of the disk or of the mount the file is on, so that nothing is copied from one to another.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const userId = (): number => process.getuid?.() ?? 0;

const hasCode = (err: unknown, code: string): boolean => typeof err === 'object' && err !== null && 'code' in err && err.code === code;

/**
 * Makes `folder`, or takes the one there when it is a real folder of this user's, and keeps it to them alone: a link, or
 * another user's folder, would give what is thrown away to someone else.
 */
function ownFolder(folder: string): void {
  try {
    fs.mkdirSync(folder, { mode: 0o700 });
  } catch (err) {
    if (!hasCode(err, 'EEXIST')) throw err;
  }
  const found = fs.lstatSync(folder);
  if (!found.isDirectory() || found.uid !== userId()) throw new Error(`${folder} is not a folder of yours: nothing was moved to the trash`);
  fs.chmodSync(folder, 0o700);
}

/** The device of the nearest folder of `file` that is there. */
function deviceOf(file: string): number {
  try {
    return fs.statSync(file).dev;
  } catch {
    return deviceOf(path.dirname(file));
  }
}

/** The folders something is mounted at, as the system lists them. */
function mountPoints(): Set<string> {
  const lines = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n');
  // The fifth field; a space, a tab, a line end and a backslash in it are written \040, \011, \012 and \134.
  const named = (field: string): string => field.replaceAll(/\\[0-7]{3}/g, (code: string) => String.fromCodePoint(Number.parseInt(code.slice(1), 8)));
  return new Set(lines.map((line) => named(line.split(' ')[4] ?? '')));
}

/**
 * The top of the disk or of the mount `folder` is on: something is mounted there (a second mount of one file system has
 * its device too), or the device changes above it.
 */
function topOf(folder: string, device: number): string {
  const mounts = mountPoints();
  let top = folder;
  while (!mounts.has(top) && path.dirname(top) !== top && fs.statSync(path.dirname(top)).dev === device) top = path.dirname(top);
  return top;
}

function homeTrash(): string {
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'Trash');
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

function localTime(date: Date): string {
  const day = `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
  return `${day}T${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}:${twoDigits(date.getSeconds())}`;
}

/** Takes a name the trash has not got yet, and writes where the file came from. */
function claim(info: string, name: string, text: string): string {
  const { name: stem, ext } = path.parse(name);
  for (let turn = 1; ; turn++) {
    const taken = turn === 1 ? name : `${stem}.${turn}${ext}`;
    try {
      fs.writeFileSync(path.join(info, `${taken}.trashinfo`), text, { flag: 'wx', mode: 0o600 });
      return taken;
    } catch (err) {
      if (!hasCode(err, 'EEXIST')) throw err;
    }
  }
}

/** Moves `file` into the trash at `folder`, `from` being what its .trashinfo says; leaves nothing there when it cannot. */
function moveInto(folder: string, file: string, from: string): void {
  const files = path.join(folder, 'files');
  const info = path.join(folder, 'info');
  // The home's trash may be the first thing under its data folder.
  fs.mkdirSync(path.dirname(folder), { recursive: true });
  for (const needed of [folder, files, info]) ownFolder(needed);
  const text = `[Trash Info]\nPath=${from.split('/').map(encodeURIComponent).join('/')}\nDeletionDate=${localTime(new Date())}\n`;
  const name = claim(info, path.basename(file), text);
  try {
    fs.renameSync(file, path.join(files, name));
  } catch (err) {
    fs.rmSync(path.join(info, `${name}.trashinfo`), { force: true });
    throw err;
  }
}

function moveToTrash(file: string): void {
  const full = path.resolve(file);
  const device = fs.lstatSync(full).dev;
  const home = homeTrash();
  if (deviceOf(home) === device) {
    try {
      moveInto(home, full, full);
      return;
    } catch (err) {
      // Two mounts of one file system have one device, and still nothing is renamed from one to the other.
      if (!hasCode(err, 'EXDEV')) throw err;
    }
  }
  // The folder as it really is: a link on the way may lead to another mount.
  const folder = fs.realpathSync(path.dirname(full));
  const top = topOf(folder, device);
  // At the top of a disk another user may have made the trash first: `moveInto` takes only one of this user's.
  moveInto(path.join(top, `.Trash-${userId()}`), full, path.relative(top, path.join(folder, path.basename(full))));
}

/** Rejects when the file cannot be moved. */
export function trashItem(file: string): Promise<void> {
  return new Promise((resolve) => {
    moveToTrash(file);
    resolve();
  });
}
