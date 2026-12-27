// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a path a session mentions is, among the folders a phone may reach (remote-files.ts).

import fs from 'fs';
import os from 'os';
import path from 'path';
import { present } from '../common/unknown-values';
import { findFilesByName } from './file-name-search';

export interface LocatedFile {
  root: string;
  relativePath: string;
}

export interface LocateResult {
  ok: boolean;
  error?: string;
  root?: string;
  relativePath?: string;
  type?: 'directory' | 'file';
  choices?: LocatedFile[];
}

/** A folder of the project, with its real path. */
interface RealFolder {
  folder: string;
  real: string;
}

/** `child` is `folder` or inside it (both real paths). */
const isInside = (folder: string, child: string): boolean => child === folder || child.startsWith(folder.endsWith(path.sep) ? folder : folder + path.sep);

function expandHome(filePath: string): string {
  const home = os.homedir();
  if (filePath === '~') return home;
  return filePath.startsWith('~/') ? path.join(home, filePath.slice(2)) : filePath;
}

/** The folders that are there, the deepest first: a file of an attached folder inside the project opens there. */
function realFolders(listed: string[]): RealFolder[] {
  const folders: RealFolder[] = [];
  for (const folder of listed) {
    try {
      folders.push({ folder, real: fs.realpathSync(folder) });
    } catch {
      // A folder that is gone holds nothing.
    }
  }
  folders.sort((a, b) => b.real.length - a.real.length);
  return folders;
}

/** The paths a mention can be: itself when absolute, else in the session's folder (`cwd`), then in each folder. */
function candidatesFor(wanted: string, cwd: unknown, folders: RealFolder[]): string[] {
  if (path.isAbsolute(wanted)) return [wanted];
  return [...(typeof cwd === 'string' && path.isAbsolute(cwd) ? [path.resolve(cwd, wanted)] : []), ...folders.map(({ folder }) => path.resolve(folder, wanted))];
}

/** The first candidate that is in one of the folders; `outside` says that one was there, but in none of them. */
function firstInside(candidates: string[], folders: RealFolder[]): { found: LocateResult | null; outside: boolean } {
  let outside = false;
  for (const candidate of candidates) {
    let real: string;
    try {
      real = fs.realpathSync(candidate);
    } catch {
      continue;
    }
    const match = folders.find(({ real: folder }) => isInside(folder, real));
    if (!match) {
      outside = true;
      continue;
    }
    const type = fs.statSync(real).isDirectory() ? 'directory' : 'file';
    return { found: { ok: true, root: match.folder, relativePath: path.relative(match.real, real), type }, outside };
  }
  return { found: null, outside };
}

/** The session's folder (when it is one of them or inside one), then the folders in the order they are listed. */
function searchOrder(cwd: unknown, folders: RealFolder[], listed: string[]): string[] {
  const searched: string[] = [];
  if (typeof cwd === 'string' && path.isAbsolute(cwd)) {
    try {
      const real = fs.realpathSync(cwd);
      if (folders.some(({ real: folder }) => isInside(folder, real))) searched.push(cwd);
    } catch {
      // A session's folder that is gone is not searched.
    }
  }
  for (const folder of listed) if (folders.some((entry) => entry.folder === folder)) searched.push(folder);
  return searched;
}

/** The files of the folders whose path ends with `name`, as { root, relativePath }. */
async function locateByName(name: string, searched: string[], folders: RealFolder[]): Promise<LocatedFile[]> {
  const placed: LocatedFile[] = [];
  for (const match of await findFilesByName(name, searched)) {
    let real: string;
    try {
      real = fs.realpathSync(match.filePath);
    } catch {
      continue;
    }
    const owner = folders.find(({ real: folder }) => isInside(folder, real));
    if (owner) placed.push({ root: owner.folder, relativePath: path.relative(owner.real, real) });
  }
  return placed;
}

/**
 * Where a path a session mentions is, for a phone to open it: { ok, root,
 * relativePath, type } with `root` one of the folders `listed()` gives, as they
 * are listed. An absolute or ~/ path is taken as is; a relative one is looked
 * for in the session's folder (`cwd`), then in each folder. A relative
 * one that is not there (only a file's name, or the end of its path) is
 * the file whose path ends with it, in those folders; when there are
 * several, `choices` lists them all ({ root, relativePath }), the first
 * one being the answer itself.
 */
export async function locatePath(listed: () => string[], filePath: string, cwd?: string): Promise<LocateResult> {
  if (typeof filePath !== 'string' || !filePath.trim()) return { ok: false, error: 'No path' };
  const wanted = expandHome(filePath);
  const folders = realFolders(listed());
  const { found, outside } = firstInside(candidatesFor(wanted, cwd, folders), folders);
  if (found) return found;
  if (!path.isAbsolute(wanted) && !wanted.startsWith('~')) {
    const placed = await locateByName(wanted, searchOrder(cwd, folders, listed()), folders);
    if (placed.length) return { ok: true, ...present(placed[0], 'a file that was found'), type: 'file', ...(placed.length > 1 ? { choices: placed } : {}) };
  }
  return { ok: false, error: outside ? 'This file is outside the folders of your projects' : `${filePath} was not found` };
}
