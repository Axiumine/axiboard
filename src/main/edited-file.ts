// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edited-file.ts — a file edited from a diff, read and saved for Git's (git.ts) and Mercurial's (hg-edit.ts).

import fs from 'fs';
import { codeOf } from '../common/unknown-values';
import { ownWriteAsync } from './agent-setup/own-writes';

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

/** The text of a file to edit, and its bytes: not one too big for the editor, nor a binary one. */
async function readText(abs: string): Promise<{ buffer: Buffer; content: string }> {
  const buffer = await fs.promises.readFile(abs);
  if (buffer.length > MAX_EDIT_BYTES) throw codedError('The file is too big to edit here', 'TOO_BIG');
  if (buffer.subarray(0, 8000).includes(0)) throw codedError('A binary file cannot be edited', 'BINARY');
  return { buffer, content: buffer.toString('utf8') };
}

type SaveAnswer = { ok: true; version: string } | { ok: false; code: 'CHANGED'; error: string; version: string };

/** Write `content`; with `expectedVersion`, a file changed on disk since is left as it is and answers CHANGED. */
async function writeUnchanged(abs: string, content: string, expectedVersion: string | undefined, versionOf: (buffer: Uint8Array) => string): Promise<SaveAnswer> {
  if (expectedVersion) {
    const current = versionOf(await fs.promises.readFile(abs));
    if (current !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version: current };
  }
  const buffer = Buffer.from(content, 'utf8');
  await ownWriteAsync([abs], () => fs.promises.writeFile(abs, buffer));
  return { ok: true, version: versionOf(buffer) };
}

export { assertEditable, readText, writeUnchanged };
