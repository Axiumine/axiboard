// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-working-file.ts — the working-tree side of a file's diff in the
// History. It goes to the merge editor, so it is held to what the viewer shows
// (project-files.ts): a text file of at most MAX_PREVIEW_BYTES, with no NUL
// byte in its first 8192 bytes and none of the extensions of a binary file.

import fs from 'fs';
import path from 'path';
import { codeOf, messageOf } from '../common/unknown-values';
import { BINARY_EXTENSIONS, MAX_PREVIEW_BYTES } from './project-files';

/** How much of a file is looked at for a NUL byte. */
const SAMPLE_BYTES = 8192;

// The words the viewer uses for a file it cannot show (project-files.ts readPreviewFile).
const TOO_LARGE = 'File is too large to preview';
const NOT_TEXT = 'File type cannot be previewed';

type WorkingFile = { content: string } | { error: string };

/** A file of a version that is longer than the room git's or hg's answer has. */
const isTooLong = (err: unknown): boolean => codeOf(err) === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER';

/** A version's side of that diff: empty where the version has no such file, refused where it is too long to be read. */
export async function readVersionSide(read: Promise<string>): Promise<WorkingFile> {
  try {
    return { content: await read };
  } catch (err) {
    return isTooLong(err) ? { error: TOO_LARGE } : { content: '' };
  }
}

/** A file's diff in the History: its older side, then its newer one, which is read only when the older one can be shown. */
export async function diffSides(older: Promise<string>, newer: () => Promise<WorkingFile>) {
  const before = await readVersionSide(older);
  if ('error' in before) return { ok: false, error: before.error };
  const after = await newer();
  if ('error' in after) return { ok: false, error: after.error };
  return { ok: true, oldContent: before.content, newContent: after.content };
}

/** For a file asked for at a version: one too long to be read is said in the viewer's words, any other failure as it is. */
export function refuseTooLong(err: unknown): never {
  throw isTooLong(err) ? new Error(TOO_LARGE, { cause: err }) : err;
}

/** A file that is not there is an empty side of the diff (it was deleted); any other failure is told. */
function unreadable(err: unknown): WorkingFile {
  const code = codeOf(err);
  return code === 'ENOENT' || code === 'ENOTDIR' ? { content: '' } : { error: `Could not read the file: ${messageOf(err)}` };
}

/**
 * The text of a file of the working tree: '' when there is none (the file is
 * deleted, or a folder), or the viewer's own words when it is too large or not text.
 */
export async function readWorkingFile(absolute: string): Promise<WorkingFile> {
  let handle: fs.promises.FileHandle;
  try {
    handle = await fs.promises.open(absolute, 'r');
  } catch (err) {
    return unreadable(err);
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return { content: '' };
    if (stat.size > MAX_PREVIEW_BYTES) return { error: TOO_LARGE };
    if (BINARY_EXTENSIONS.has(path.extname(absolute).toLowerCase())) return { error: NOT_TEXT };
    const bytes = await handle.readFile();
    return bytes.subarray(0, SAMPLE_BYTES).includes(0) ? { error: NOT_TEXT } : { content: bytes.toString('utf8') };
  } catch (err) {
    return unreadable(err);
  } finally {
    await handle.close();
  }
}
