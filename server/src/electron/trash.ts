// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// `shell.trashItem`, as the freedesktop.org Trash specification has it: the trash of the home folder, or the one at the top
// of the disk the file is on, so that nothing is copied from one disk to another.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

interface Trash {
  folder: string;
  /** What the path of the file is written against in its .trashinfo: nothing in the home's trash. */
  base: string | null;
}

/** The device of the nearest folder of `file` that is there. */
function deviceOf(file: string): number {
  try {
    return fs.statSync(file).dev;
  } catch {
    return deviceOf(path.dirname(file));
  }
}

/** The folder the disk of `file` is mounted at. */
function topOf(file: string, device: number): string {
  let folder = path.dirname(file);
  while (path.dirname(folder) !== folder && fs.statSync(path.dirname(folder)).dev === device) folder = path.dirname(folder);
  return folder;
}

function trashFor(file: string): Trash {
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const home = path.join(data, 'Trash');
  const device = fs.lstatSync(file).dev;
  if (deviceOf(home) === device) return { folder: home, base: null };
  const top = topOf(file, device);
  const folder = path.join(top, `.Trash-${process.getuid?.() ?? 0}`);
  // A link put there would send what is thrown away somewhere else.
  if (fs.existsSync(folder) && !fs.lstatSync(folder).isDirectory()) throw new Error(`${folder} is not a folder: nothing was moved to the trash`);
  return { folder, base: top };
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
      if (!(typeof err === 'object' && err !== null && 'code' in err && err.code === 'EEXIST')) throw err;
    }
  }
}

function moveToTrash(file: string): void {
  const full = path.resolve(file);
  const { folder, base } = trashFor(full);
  const files = path.join(folder, 'files');
  const info = path.join(folder, 'info');
  fs.mkdirSync(files, { recursive: true, mode: 0o700 });
  fs.mkdirSync(info, { recursive: true, mode: 0o700 });
  const from = base === null ? full : path.relative(base, full);
  const text = `[Trash Info]\nPath=${from.split('/').map(encodeURIComponent).join('/')}\nDeletionDate=${localTime(new Date())}\n`;
  const name = claim(info, path.basename(full), text);
  try {
    fs.renameSync(full, path.join(files, name));
  } catch (err) {
    fs.rmSync(path.join(info, `${name}.trashinfo`), { force: true });
    throw err;
  }
}

/** Rejects when the file cannot be moved. */
export function trashItem(file: string): Promise<void> {
  return new Promise((resolve) => {
    moveToTrash(file);
    resolve();
  });
}
