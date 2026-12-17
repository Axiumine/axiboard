// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** How many links in a row are followed to the file a write lands in. */
const MAX_LINKS = 16;

/** The file a write to `file` lands in: where a symbolic link ends, or `file` itself while it is not there. */
function targetOf(file: string, hops = 0): string {
  try { return fs.realpathSync(file); } catch { /* not there, or a link to nothing: the next lines look */ }
  if (hops >= MAX_LINKS) return file;
  // A link that leads nowhere yet: writing makes the file it points at, as writing in place did.
  try { return targetOf(path.resolve(path.dirname(file), fs.readlinkSync(file)), hops + 1); } catch { return file; }
}

/**
 * Write a file whole or not at all: the text goes to a file beside it, which
 * takes the name once it is complete, so a crash or a full disk leaves the old
 * file or the new one, never a cut one. A symbolic link is written through (its
 * target is replaced and the link stays), and the file keeps its mode; one the
 * user cannot write is left as it is. `mode` is for a file that is new.
 */
export function writeFileThrough(file: string, data: string | Buffer, mode = 0o666): void {
  const target = targetOf(file);
  let current: fs.Stats | null = null;
  try { current = fs.statSync(target); } catch { /* a new file */ }
  // Renaming over a file needs only its folder to be writable, so ask about the file itself.
  if (current) fs.accessSync(target, fs.constants.W_OK);
  const kept = current ? current.mode & 0o777 : mode;
  const temporary = `${target}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, data, { mode: kept });
    // The system's umask trimmed the mode of the new file; the old file's own mode is what it keeps.
    if (current) fs.chmodSync(temporary, kept);
    fs.renameSync(temporary, target);
  } catch (err) {
    try { fs.rmSync(temporary, { force: true }); } catch { /* the first error is the one to report */ }
    throw err;
  }
}
