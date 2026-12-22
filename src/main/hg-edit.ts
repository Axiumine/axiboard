// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-edit.ts — a changed file of a Mercurial repository edited from the diff, as git.ts does for Git's. The
// copy it is compared with is the parent revision's: there is no staged one.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { assertEditable, readText, writeUnchanged } from './edited-file';
import { hgStatus } from './hg-status';
import { parentCopy, repoPath, rootOf } from './hg-repo';
import type { readEditableFile as gitReadEditableFile, saveEditedFile as gitSaveEditedFile } from './git';

/** 40 hex digits, as git.ts's: remote-api.ts takes no other shape from a phone. */
const fileVersion = (buffer: Uint8Array): string => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 40);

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
  await assertEditable(abs);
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
  const { buffer, content } = await readText(abs);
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
  return writeUnchanged(abs, content, expectedVersion, fileVersion);
}

export { readEditableFile, saveEditedFile };
