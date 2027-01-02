// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of a Workboard. What agents and the user make there is a file of the project's folder, under workboard/; a
// widget may also show a file of the project that was there before. Every path is looked at here: none leads out of the
// folder it is said to be in, not even through a link.
//
// A new file never takes the place of one that is there. One that is there is written only while it still has the bytes
// that were read.
import fs from 'fs';
import path from 'path';
import { codeOf } from '../../common/unknown-values';
import { writeFileThrough } from '../atomic-write';
import { resolveProjectEntry, sha1Hex } from '../project-files';
import { WorkboardError } from './error';

export const WORKBOARD_DIR = 'workboard';
export type WorkboardFolder = 'documents' | 'diagrams' | 'layouts' | 'assets';

const MOST_NAMES = 200;
const LONGEST_NAME = 80;
/** Names that Windows keeps for itself. */
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/i;
// eslint-disable-next-line no-control-regex -- the characters no file name may hold, those below the blank among them
const FORBIDDEN = /[\u0000-\u001f\\/:*?"<>|]/g;

/** What a name becomes as the name of a file: one piece, not hidden, that every system takes. */
export function fileNameOf(name: string, or: string): string {
  const clean = name.replace(FORBIDDEN, ' ').replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME);
  let from = 0;
  while (clean.charAt(from) === '.') from++;
  let to = clean.length;
  while (to > from && '. '.includes(clean.charAt(to - 1))) to--;
  const kept = clean.slice(from, to).trim();
  return !kept || RESERVED.test(kept) ? or : kept;
}

export interface FileRead {
  bytes: Buffer;
  /** The sha1 of the bytes: who writes says which ones it has seen. */
  version: string;
}
export type Rewritten = { ok: true; version: string } | { ok: false; changed: true; version: string };

/** The real folder for the files of a kind, made when it is not there. A link in its place is refused: it could lead anywhere. */
function folderFor(root: string, folder: WorkboardFolder): string {
  const real = fs.realpathSync(root);
  const dir = path.join(real, WORKBOARD_DIR, folder);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.realpathSync(dir) !== dir) throw new WorkboardError(`${WORKBOARD_DIR}/${folder} is a link to another folder: nothing is written there.`);
  return dir;
}

/** Makes a file that was not there; false when there is one with this name. */
function madeNew(file: string, bytes: string | Buffer): boolean {
  try {
    fs.writeFileSync(file, bytes, { flag: 'wx' });
    return true;
  } catch (err) {
    if (codeOf(err) === 'EEXIST') return false;
    throw err;
  }
}

export interface NewFile {
  folder: WorkboardFolder;
  name: string;
  /** With its dot. */
  ext: string;
  bytes: string | Buffer;
}

/** Makes a new file, with a number after its name when there is one already; its path from the project's folder. */
export function createFile(root: string, { folder, name, ext, bytes }: NewFile): string {
  const dir = folderFor(root, folder);
  const base = fileNameOf(name, 'untitled');
  for (let count = 1; count <= MOST_NAMES; count++) {
    const numbered = count === 1 ? base : `${base} ${count}`;
    const file = numbered + ext;
    if (madeNew(path.join(dir, file), bytes)) return [WORKBOARD_DIR, folder, file].join('/');
  }
  throw new WorkboardError(`There are too many files called ${base} in ${WORKBOARD_DIR}/${folder}.`);
}

export function readFile(root: string, relative: string, most: number): FileRead {
  const { resolved } = resolveProjectEntry(root, relative);
  const stat = fs.statSync(resolved);
  if (!stat.isFile()) throw new WorkboardError(`${relative} is not a file.`);
  if (stat.size > most) throw new WorkboardError(`${relative} is too large to be shown here.`);
  const bytes = fs.readFileSync(resolved);
  return { bytes, version: sha1Hex(bytes) };
}

/** Writes over a file that still has the bytes of `version`; otherwise nothing is written. */
export function rewriteFile(root: string, relative: string, bytes: string | Buffer, version: string): Rewritten {
  const { root: real, resolved } = resolveProjectEntry(root, relative);
  // A link could point at a file that is not written from a board, whatever its own name says.
  if (resolved !== path.resolve(real, relative)) throw new WorkboardError(`${relative} is a link: nothing is written through it.`);
  const now = sha1Hex(fs.readFileSync(resolved));
  if (now !== version) return { ok: false, changed: true, version: now };
  writeFileThrough(resolved, bytes);
  return { ok: true, version: sha1Hex(Buffer.from(bytes)) };
}

/** What a file was before it was written over, and the version it got: with both it can be put back. */
export interface Replaced {
  before: string;
  version: string;
}

/** Writes over a text file that was read, and gives what it was. */
export function replaceFile(root: string, relative: string, bytes: string, version: string): Replaced {
  const before = fs.readFileSync(resolveProjectEntry(root, relative).resolved, 'utf8');
  const written = rewriteFile(root, relative, bytes, version);
  if (!written.ok) throw new WorkboardError(`${relative} has changed since it was read: read it again and send the new "version".`);
  return { before, version: written.version };
}

/** Puts back what a file was; false when it has changed since, as it is then left as it is. */
export function putBack(root: string, relative: string, { before, version }: Replaced): boolean {
  return rewriteFile(root, relative, before, version).ok;
}

/** Takes away a file that was just made, when what it was made for failed. */
export function dropFile(root: string, relative: string): void {
  fs.rmSync(path.join(fs.realpathSync(root), relative), { force: true });
}
