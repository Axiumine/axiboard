// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file a phone uploads into a folder of a project, piece by piece (remote-files.ts).

import fs from 'fs';
import path from 'path';
import { messageOf } from '../common/unknown-values';
import { checkEntryName, entryExists, resolveTargetFolder } from './file-management';
import { UPLOAD_ID, UPLOAD_INTERRUPTED, dropPart, moveIntoPlace, partFile, writePiece } from './file-pieces';

/** One piece of an upload, as the phone sends it. */
export interface UploadPiece {
  upload?: unknown;
  offset: number;
  base64?: string;
  last?: boolean;
  conflict?: string;
  abort?: boolean;
}

export interface UploadResult {
  ok: boolean;
  error?: string;
  aborted?: true;
  received?: number;
  relativePath?: string;
  name?: string;
  size?: number;
}

/** For a `name` that `folder` has an entry of already: "name (1).ext", "name (2).ext"… the first that is free. */
function freeEntryName(folder: string, name: string): string {
  // extname is '' for ".env", so a dotfile keeps its whole name as the stem.
  const ext = path.extname(name);
  const stem = ext ? name.slice(0, -ext.length) : name;
  for (let n = 1; n < 10000; n++) {
    const candidate = `${stem} (${n})${ext}`;
    if (!entryExists(path.join(folder, candidate))) return candidate;
  }
  throw new Error('Could not find a free name for the file');
}

/** Where an upload goes. */
export interface UploadTarget {
  projectPath: string;
  folderRelative: string;
  name: string;
}

interface Uploads {
  uploadsDir: string;
  trash: (target: string) => Promise<void> | void;
}

/** A piece with what is left out filled in, or null when it names no upload. */
function pieceOf(piece: UploadPiece | null | undefined) {
  const { upload, offset, base64 = '', last = false, conflict = 'keep-both', abort = false } = piece || { offset: 0 }; // no piece has no upload
  if (typeof upload !== 'string' || !UPLOAD_ID.test(upload)) return null;
  return { upload, offset, base64, last, conflict, abort };
}

/** Where the finished file goes: beside an entry of that name, or in its place; a folder is never replaced. */
async function placeFor(folder: string, name: string, { conflict, trash }: { conflict: string; trash: Uploads['trash'] }): Promise<{ target: string } | { error: string }> {
  const target = path.join(folder, name);
  if (!entryExists(target)) return { target };
  if (conflict !== 'replace') return { target: path.join(folder, freeEntryName(folder, name)) };
  if (fs.lstatSync(target).isDirectory()) return { error: `A folder called "${name}" is already there` };
  await trash(target);
  return { target };
}

/**
 * One piece of a file a phone uploads into `folderRelative` of the project,
 * as `name`. `piece` is { upload, offset, base64, last, conflict, abort }:
 * pieces come in order from offset 0, and a piece sent again (its answer got
 * lost) is written again at its offset. With `last` the file goes into the
 * folder: beside an entry of that name ('keep-both', the default, as
 * "name (1).ext") or in its place ('replace': the old file goes to the Trash
 * through `trash`; a folder is never replaced). `abort` drops what came so
 * far. Resolves { ok, received }, with { relativePath, name, size } after the
 * last piece, or { ok: false, error }.
 */
export async function uploadProjectFileChunk({ projectPath, folderRelative, name }: UploadTarget, piece: UploadPiece | null | undefined, { uploadsDir, trash }: Uploads): Promise<UploadResult> {
  try {
    const sent = pieceOf(piece);
    if (!sent) return { ok: false, error: 'Invalid upload' };
    const { upload, offset } = sent;
    if (sent.abort) {
      dropPart(uploadsDir, upload);
      return { ok: true, aborted: true };
    }
    if (!Number.isInteger(offset) || offset < 0) return { ok: false, error: 'Invalid upload' };
    checkEntryName(name);
    const { root, folder } = resolveTargetFolder(projectPath, folderRelative);
    const received = writePiece(uploadsDir, { upload, offset, data: Buffer.from(sent.base64, 'base64') });
    if (received === null) return { ok: false, error: UPLOAD_INTERRUPTED };
    if (!sent.last) return { ok: true, received };
    const place = await placeFor(folder, name, { conflict: sent.conflict, trash });
    if ('error' in place) return { ok: false, error: place.error };
    moveIntoPlace(partFile(uploadsDir, upload), place.target);
    return { ok: true, received, relativePath: path.relative(root, place.target), name: path.basename(place.target), size: received };
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }
}
