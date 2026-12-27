// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fieldOf } from '../common/unknown-values';

/** How many links in a row are followed to the file a write lands in. */
const MAX_LINKS = 16;

/** What a failed rename says when the file is in use (an editor or an antivirus has it open: Windows), or the folder cannot be written to. */
const IN_USE = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** How long to wait before each new try of a rename that failed: 310 ms at most in all, for callers that wait for the write. */
const RETRY_WAITS_MS = [10, 20, 40, 80, 160];

const isInUse = (err: unknown): boolean => IN_USE.has(String(fieldOf(err, 'code')));

/** Wait without leaving the thread, as the callers of a write are synchronous. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT)), 0, 0, ms);
}

/** Rename, and try again after a short wait while the file is in use; the error of the last try is thrown. */
function renameWhenFree(from: string, to: string): void {
  for (const wait of RETRY_WAITS_MS) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      if (!isInUse(err)) throw err;
    }
    pause(wait);
  }
  fs.renameSync(from, to);
}

/** The file a write to `file` lands in: where a symbolic link ends, or `file` itself while it is not there. */
function targetOf(file: string, hops = 0): string {
  try {
    return fs.realpathSync(file);
  } catch {
    /* not there, or a link to nothing: the next lines look */
  }
  if (hops >= MAX_LINKS) return file;
  // A link that leads nowhere yet: writing makes the file it points at, as writing in place did.
  try {
    return targetOf(path.resolve(path.dirname(file), fs.readlinkSync(file)), hops + 1);
  } catch {
    return file;
  }
}

/**
 * Write a file whole or not at all: the text goes to a file beside it, which
 * takes the name once it is complete, so a crash or a full disk leaves the old
 * file or the new one, never a cut one. A symbolic link is written through (its
 * target is replaced and the link stays), and the file keeps its mode; one the
 * user cannot write is left as it is. `mode` is for a file that is new.
 * A file that another program holds (renaming over it fails, as it can on
 * Windows) is waited for a moment, and then written where it is, as it was
 * before the rename: the piece beside it is taken away either way.
 */
export function writeFileThrough(file: string, data: string | Buffer, mode = 0o666): void {
  const target = targetOf(file);
  let current: fs.Stats | null = null;
  try {
    current = fs.statSync(target);
  } catch {
    /* a new file */
  }
  // Renaming over a file needs only its folder to be writable, so ask about the file itself.
  if (current) fs.accessSync(target, fs.constants.W_OK);
  const kept = current ? current.mode & 0o777 : mode;
  const temporary = `${target}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, data, { mode: kept });
    // The system's umask trimmed the mode of the new file; the old file's own mode is what it keeps.
    if (current) fs.chmodSync(temporary, kept);
    renameWhenFree(temporary, target);
  } catch (err) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      /* the first error is the one to report */
    }
    if (!isInUse(err)) throw err;
    console.warn(`[files] could not replace ${target} by a new file (${String(fieldOf(err, 'code'))}): written where it is`);
    fs.writeFileSync(target, data, { mode: kept });
  }
}
