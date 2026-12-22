// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-edit.ts — a changed file of a Mercurial repository edited from the diff, as git.ts does for Git's. The
// copy it is compared with is the parent revision's: there is no staged one.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { hgStatus } from './hg-status';
import { parentCopy, repoPath, rootOf } from './hg-repo';
import type { readEditableFile as gitReadEditableFile, saveEditedFile as gitSaveEditedFile } from './git';
import { codeOf } from '../common/unknown-values';

const MAX_EDIT_BYTES = 2_000_000;
/** 40 hex digits, as git.ts's: remote-api.ts takes no other shape from a phone. */
const fileVersion = (buffer: Uint8Array): string => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 40);
const codedError = (message: string, code: string): Error => Object.assign(new Error(message), { code });

/** A folder of the path that is a link may lead out of the repository, or into .hg. */
async function assertPlainFolders(root: string, abs: string): Promise<void> {
  const [top, parent] = await Promise.all([fs.promises.realpath(root), fs.promises.realpath(path.dirname(abs))]);
  if (parent !== top) repoPath(top, parent);
}

/** A file of the repository that may be written: on disk, a plain file, not a link out of it. */
async function editablePath(dir: string, filePath: string): Promise<{ root: string; relative: string; abs: string }> {
  const root = rootOf(dir);
  const relative = repoPath(root, filePath);
  const abs = path.join(root, relative);
  let stat: fs.Stats;
  try { stat = await fs.promises.lstat(abs); } catch (err) {
    if (codeOf(err) === 'ENOENT') throw codedError('The file is not on disk', 'MISSING');
    throw err;
  }
  if (stat.isSymbolicLink()) throw codedError('A link cannot be edited here', 'LINK');
  if (!stat.isFile()) throw codedError('Only a file can be edited', 'NOT_FILE');
  await assertPlainFolders(root, abs);
  return { root, relative, abs };
}

/**
 * A changed file to edit: its text on disk, the version to save it against, and `base`, what its changes are
 * measured from: the parent's copy (under the old name after a rename), nothing for a file the parent does not
 * have, the text itself for a file in conflict.
 */
async function readEditableFile(dir: string, filePath: string): ReturnType<typeof gitReadEditableFile> {
  const { root, relative, abs } = await editablePath(dir, filePath);
  const buffer = await fs.promises.readFile(abs);
  if (buffer.length > MAX_EDIT_BYTES) throw codedError('The file is too big to edit here', 'TOO_BIG');
  if (buffer.subarray(0, 8000).includes(0)) throw codedError('A binary file cannot be edited', 'BINARY');
  const content = buffer.toString('utf8');
  const change = (await hgStatus(root)).find((item) => item.path === relative);
  const base = change?.status === 'conflicted' ? content : await parentCopy(root, change?.oldPath ?? relative);
  return { content, version: fileVersion(buffer), base };
}

/**
 * Write an edited file to the working directory. With `expectedVersion` (from readEditableFile) a file changed
 * on disk since is not overwritten: the answer says CHANGED, with the version now on disk.
 */
async function saveEditedFile(dir: string, filePath: string, content: unknown, expectedVersion?: string): ReturnType<typeof gitSaveEditedFile> {
  if (typeof content !== 'string') throw new Error('No text to save');
  const { abs } = await editablePath(dir, filePath);
  if (expectedVersion) {
    const current = fileVersion(await fs.promises.readFile(abs));
    if (current !== expectedVersion) return { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version: current };
  }
  const buffer = Buffer.from(content, 'utf8');
  await fs.promises.writeFile(abs, buffer);
  return { ok: true, version: fileVersion(buffer) };
}

export { readEditableFile, saveEditedFile };
