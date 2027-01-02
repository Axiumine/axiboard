// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edited-file.ts — a file edited from a diff, read and saved for Git's (git.ts) and Mercurial's (hg-edit.ts).

import { isUtf8 } from 'node:buffer';
import fs from 'fs';
import { codeOf } from '../common/unknown-values';
import { ownWriteAsync } from './agent-setup/own-writes';
import { NOT_UTF8 } from './text-bytes';
import { keepLineEnds } from './text-line-ends';

const MAX_EDIT_BYTES = 2_000_000;
const codedError = (message: string, code: string): Error => Object.assign(new Error(message), { code });

/** Only a file that is on disk, plain and not a link may be written. */
async function assertEditable(abs: string): Promise<void> {
  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(abs);
  } catch (err) {
    if (codeOf(err) === 'ENOENT') throw codedError('The file is not on disk', 'MISSING');
    throw err;
  }
  if (stat.isSymbolicLink()) throw codedError('A link cannot be edited here', 'LINK');
  if (!stat.isFile()) throw codedError('Only a file can be edited', 'NOT_FILE');
}

/** The text of a file to edit, and its bytes: not one too big for the editor, a binary one, nor one that is not UTF-8. */
async function readText(abs: string): Promise<{ buffer: Buffer; content: string }> {
  const buffer = await fs.promises.readFile(abs);
  if (buffer.length > MAX_EDIT_BYTES) throw codedError('The file is too big to edit here', 'TOO_BIG');
  if (buffer.subarray(0, 8000).includes(0)) throw codedError('A binary file cannot be edited', 'BINARY');
  if (!isUtf8(buffer)) throw codedError(NOT_UTF8, 'NOT_UTF8');
  return { buffer, content: buffer.toString('utf8') };
}

type SaveAnswer = { ok: true; version: string } | { ok: false; code: 'CHANGED'; error: string; version: string };

/**
 * Write `content`, with the file's own line ends (text-line-ends.ts); with `expectedVersion`, a file changed on disk
 * since is left as it is and answers CHANGED. Over bytes that are not UTF-8, nothing.
 */
async function writeUnchanged(abs: string, content: string, expectedVersion: string | undefined, versionOf: (buffer: Uint8Array) => string): Promise<SaveAnswer> {
  const current = await fs.promises.readFile(abs);
  const version = versionOf(current);
  if (expectedVersion && version !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version };
  // Written again since it was read, by an agent say: the marks it would be shown with would go over its bytes.
  if (!isUtf8(current)) throw codedError(NOT_UTF8, 'NOT_UTF8');
  const buffer = Buffer.from(keepLineEnds(current.toString('utf8'), content), 'utf8');
  await ownWriteAsync([abs], () => fs.promises.writeFile(abs, buffer));
  return { ok: true, version: versionOf(buffer) };
}

export { assertEditable, readText, writeUnchanged };
