// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that go to the other devices, a piece at a time up, and those sent here, a piece at a time down.
import type { SentFile } from '@axiboard/shared/notifications-model';
import { SENT_PIECE_BYTES } from '@axiboard/shared/send-model';
import { randomUUID } from 'node:crypto';
import { open, rm, stat, type FileHandle } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { act } from '../../ui/act';
import type { Link } from '../../link/link';

export interface LocalFile {
  readonly path: string;
  readonly name: string;
  readonly size: number;
}

export async function localFile(path: string): Promise<LocalFile> {
  const found = await stat(path);
  if (!found.isFile()) throw new Error(`${path} is not a file`);
  return { path, name: basename(path), size: found.size };
}

/** Sends the pieces of an open file; the id the computer keeps it under. */
async function sendPieces(link: Link, handle: FileHandle, { name, size }: LocalFile, upload: string): Promise<string> {
  const buffer = Buffer.alloc(SENT_PIECE_BYTES);
  for (let offset = 0; ;) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    const last = offset + bytesRead >= size;
    if (!bytesRead && !last) throw new Error('The file changed while it uploaded.');
    const answer = await act(link, 'upload-sent-file-chunk', name, { upload, offset, size, base64: buffer.subarray(0, bytesRead).toString('base64'), last });
    offset += bytesRead;
    if (!last) continue;
    if (!answer.file) throw new Error('The computer did not take the file');
    return answer.file.id;
  }
}

/** One file up to the computer; what came of one that did not arrive is forgotten. */
export async function uploadFile(link: Link, file: LocalFile): Promise<string> {
  const upload = randomUUID();
  const handle = await open(file.path);
  try {
    return await sendPieces(link, handle, file, upload);
  } catch (error) {
    await link.request('upload-sent-file-chunk', file.name, { upload, offset: 0, abort: true }).catch(() => undefined);
    throw error;
  } finally {
    await handle.close();
  }
}

async function receivePieces(link: Link, handle: FileHandle, id: string): Promise<void> {
  for (let offset = 0; ;) {
    const piece = await act(link, 'read-sent-file-chunk', id, offset);
    if (piece.base64 === undefined) throw new Error('The file could not be read');
    const bytes = Buffer.from(piece.base64, 'base64');
    await handle.write(bytes);
    offset += bytes.length;
    if (!bytes.length || offset >= (piece.size ?? 0)) return;
  }
}

/** One file sent here, saved in `folder`; a file of that name there is never written over. */
export async function downloadFile(link: Link, file: SentFile, folder: string): Promise<string> {
  const target = join(folder, basename(file.name));
  const handle = await open(target, 'wx');
  try {
    await receivePieces(link, handle, file.id);
    return target;
  } catch (error) {
    await rm(target, { force: true });
    throw error;
  } finally {
    await handle.close();
  }
}
