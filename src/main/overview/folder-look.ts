// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking into a folder without taking "it cannot be told" for "there is nothing": only a file system that says there is
// no such file means that. A folder without permission, a drive that went away or one that hangs is an error.
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, messageOf } from '../../common/unknown-values';
import { SourceError } from './reading';
import { startTimeLimit, type TimeLimit } from './time-limit';

/** Well under git's own limit of a minute, which is as long as a whole source may take. */
export const FOLDER_MS = 10_000;

/** What a look at a folder gave, or why it could not be read. */
export type Looked<T> = { folder: string } & ({ found: T } | { unread: string });

const NOT_THERE = 'not-there';
const isNotThere = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(codeOf(error) ?? '');

const notOpened = (folder: string, error: unknown): SourceError =>
  new SourceError(`The folder ${path.basename(folder)} ${codeOf(error) === 'ENOENT' ? 'is not there' : 'cannot be opened'}.`, isNotThere(error) ? { code: NOT_THERE } : {});

const limitOf = (folder: string): TimeLimit =>
  startTimeLimit(FOLDER_MS, `The folder ${path.basename(folder)} did not answer within ${FOLDER_MS / 1000} seconds.`);

/** Opens it for real: a permission of the system, such as macOS's on Documents, shows only then. */
async function openFolder(folder: string): Promise<void> {
  try {
    await (await fs.promises.opendir(folder)).close();
    await fs.promises.access(folder, fs.constants.R_OK | fs.constants.X_OK);
  } catch (error) {
    throw notOpened(folder, error);
  }
}

/** Why a folder that was there cannot be opened now; null when it can, or when it is there no more. */
export async function whyClosed(folder: string): Promise<string | null> {
  const limit = limitOf(folder);
  try {
    await limit.within(() => openFolder(folder));
    return null;
  } catch (error) {
    return error instanceof SourceError && error.code === NOT_THERE ? null : messageOf(error);
  } finally {
    limit.end();
  }
}

/** Whether `folder` has an entry with this name. */
export async function hasEntry(folder: string, name: string): Promise<boolean> {
  try {
    await fs.promises.lstat(path.join(folder, name));
    return true;
  } catch (error) {
    if (isNotThere(error)) return false;
    throw notOpened(folder, error);
  }
}

/** The folder that has the entry: this one or, unless only its own counts, the nearest above it. */
export async function holderOf(folder: string, name: string, isOwn: boolean): Promise<string | null> {
  if (await hasEntry(folder, name)) return folder;
  const parent = path.dirname(folder);
  return isOwn || parent === folder ? null : holderOf(parent, name, isOwn);
}

/** One look at one folder: what goes wrong, or takes too long, is of that folder alone. */
export async function look<T>(folder: string, work: () => Promise<T>): Promise<Looked<T>> {
  const limit = limitOf(folder);
  try {
    await limit.within(() => openFolder(folder));
    return { folder, found: await limit.within(work) };
  } catch (error) {
    return { folder, unread: messageOf(error) };
  } finally {
    limit.end();
  }
}
