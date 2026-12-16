// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file that travels to or from a phone a piece at a time, one message each,
// well under the protocol's frame limit: into a project (remote-files.ts) and
// between devices (sent-files.ts). What comes goes into a part file named after
// its upload, so a file half sent never shows up where it is going.

import fs from 'node:fs';
import path from 'node:path';

/** The name a phone gives an upload. */
export const UPLOAD_ID = /^[A-Za-z0-9_-]{16,64}$/;
export const UPLOAD_INTERRUPTED = 'The upload was interrupted. Try again.';
/** A part file nobody finished (the phone gave up, the app quit) goes after this long. */
export const STALE_UPLOAD_MS = 24 * 60 * 60 * 1000;
/** A download to the phone comes in pieces this big. */
export const DOWNLOAD_PIECE_BYTES = 2 * 1024 * 1024;
/** How many finished uploads are remembered. */
const FINISHED_KEPT = 100;

export interface Piece {
  upload: string;
  offset: number;
  data: Buffer;
}

export type ReadPiece = { ok: true; size: number; modified: number; base64: string } | { ok: false; error: string };

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code;

export function partFile(dir: string, upload: string): string {
  return path.join(dir, `${upload}.part`);
}

/** Forgets what came of an upload. */
export function dropPart(dir: string, upload: string): void {
  fs.rmSync(partFile(dir, upload), { force: true });
}

/** A folder that cannot be listed keeps them: the upload that asked goes on. */
export function removeStaleParts(dir: string, now: number = Date.now()): void {
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    // Tried again at the next upload.
  }
  for (const name of names) {
    if (!name.endsWith('.part')) continue;
    const file = path.join(dir, name);
    try {
      if (now - fs.statSync(file).mtimeMs > STALE_UPLOAD_MS) fs.rmSync(file, { force: true });
    } catch {
      // Finished or dropped meanwhile.
    }
  }
}

/**
 * Writes a piece at its offset, in order from 0; one sent again (its answer got
 * lost) replaces what it wrote the first time. Returns how much of the file has
 * come, or null when what should be before this piece is not there.
 */
export function writePiece(dir: string, { upload, offset, data }: Piece): number | null {
  const part = partFile(dir, upload);
  if (offset === 0) {
    fs.mkdirSync(dir, { recursive: true });
    removeStaleParts(dir);
    fs.writeFileSync(part, data);
    return data.length;
  }
  let fd: number;
  try {
    fd = fs.openSync(part, 'r+');
  } catch (err) {
    if (codeOf(err) === 'ENOENT') return null;
    throw err;
  }
  try {
    if (fs.fstatSync(fd).size < offset) return null;
    fs.ftruncateSync(fd, offset);
    if (data.length) fs.writeSync(fd, data, 0, data.length, offset);
  } finally {
    fs.closeSync(fd);
  }
  return offset + data.length;
}

/** The part file where it was going: a rename, or a copy when that is on another volume. */
export function moveIntoPlace(part: string, target: string): void {
  try {
    fs.renameSync(part, target);
  } catch (err) {
    if (codeOf(err) !== 'EXDEV') throw err;
    fs.copyFileSync(part, target);
    fs.rmSync(part, { force: true });
  }
}

/**
 * A piece of `file` from byte `offset`. The phone asks for the next one at the
 * offset it got to, and stops if `size` or `modified` change on the way.
 */
export function readPiece(file: string, offset: number, pieceBytes: number = DOWNLOAD_PIECE_BYTES): ReadPiece {
  // Checked before opening: opening a named pipe would wait for a writer.
  if (!fs.statSync(file).isFile()) return { ok: false, error: 'This is not a file' };
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (!Number.isInteger(offset) || offset < 0 || offset > stat.size) return { ok: false, error: 'The file changed on the computer' };
    const buffer = Buffer.alloc(Math.min(pieceBytes, stat.size - offset));
    const read = buffer.length ? fs.readSync(fd, buffer, 0, buffer.length, offset) : 0;
    return { ok: true, size: stat.size, modified: stat.mtimeMs, base64: buffer.subarray(0, read).toString('base64') };
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The answers of the uploads finished lately, by upload: the last piece sent
 * again, because its answer got lost, gets the same one instead of an
 * interrupted upload.
 */
export class FinishedUploads<Answer> {
  readonly #answers = new Map<unknown, Answer>();

  get(upload: unknown): Answer | undefined {
    return this.#answers.get(upload);
  }

  keep(upload: unknown, answer: Answer): void {
    this.#answers.set(upload, answer);
    if (this.#answers.size > FINISHED_KEPT) this.#answers.delete(this.#answers.keys().next().value);
  }
}
