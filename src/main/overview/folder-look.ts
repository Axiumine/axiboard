// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking into a folder without taking "it cannot be told" for "there is nothing": only a file system that says there is
// no such file means that. A folder without permission, a drive that went away or one that hangs is an error.
import fs from 'node:fs';
import path from 'node:path';
import { codeOf, messageOf } from '../../common/unknown-values';
import { isInside, realOrResolvedAsync, realpathAsync } from '../real-path';
import { SourceError } from './reading';
import { startTimeLimit, type TimeLimit } from './time-limit';

/** Well under git's own limit of a minute, which is as long as a whole source may take. */
export const FOLDER_MS = 10_000;

/** What a look at a folder gave, or why it could not be read. */
export type Looked<T> = { folder: string } & ({ found: T } | { unread: string });

const NOT_THERE = 'not-there';
const isNotThere = (error: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes(codeOf(error) ?? '');

const notOpened = (folder: string, error: unknown): SourceError => new SourceError(`The folder ${path.basename(folder)} ${codeOf(error) === 'ENOENT' ? 'is not there' : 'cannot be opened'}.`, isNotThere(error) ? { code: NOT_THERE } : {});

const limitOf = (folder: string): TimeLimit => startTimeLimit(FOLDER_MS, `The folder ${path.basename(folder)} did not answer within ${FOLDER_MS / 1000} seconds.`);

/** Opens it for real: a permission of the system, such as macOS's on Documents, shows only then. */
async function tryToOpen(folder: string): Promise<void> {
  try {
    await (await fs.promises.opendir(folder)).close();
    await fs.promises.access(folder, fs.constants.R_OK | fs.constants.X_OK);
  } catch (error) {
    throw notOpened(folder, error);
  }
}

/** The folders being opened. One that hangs holds a thread of the few that read the disk for the whole app: who looks again waits for the same. */
const opening = new Map<string, Promise<void>>();

function openFolder(folder: string): Promise<void> {
  const known = opening.get(folder);
  if (known) return known;
  const opened = tryToOpen(folder).finally(() => {
    opening.delete(folder);
  });
  opening.set(folder, opened);
  return opened;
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

/**
 * Where an entry of `folder` really is; null when there is none. One that leads out of the folder is an error: the rest of
 * the app does not open it (project-files.ts), and what is read here goes to the paired devices too.
 */
export async function entryIn(folder: string, name: string): Promise<string | null> {
  if (!(await hasEntry(folder, name))) return null;
  const places = await Promise.all([realpathAsync(folder), realpathAsync(path.join(folder, name))]).catch(() => null);
  if (!places) throw new SourceError(`${name} cannot be read.`);
  const [root, entry] = places;
  if (!isInside(entry, root)) throw new SourceError(`${name} leads out of the folder ${path.basename(folder)}.`);
  return entry;
}

/** The same for a file, with what the disk says of it. Anything else is an error, and is not opened: a pipe would never end. */
export async function fileIn(folder: string, name: string): Promise<{ file: string; stat: fs.Stats } | null> {
  const file = await entryIn(folder, name);
  if (file === null) return null;
  const stat = await fs.promises.stat(file).catch(() => null);
  if (!stat) throw new SourceError(`${name} cannot be read.`);
  if (!stat.isFile()) throw new SourceError(`${name} is not a file.`);
  return { file, stat };
}

/** Where a folder really is, or would be if it were there; null when its disk does not say in its time. */
export async function realPlaceOf(folder: string): Promise<string | null> {
  const limit = limitOf(folder);
  try {
    return await limit.within(async () => {
      // One that cannot be opened has a place all the same: only one that hangs is not asked for more.
      await openFolder(folder).catch(() => undefined);
      return realOrResolvedAsync(folder);
    });
  } catch {
    return null;
  } finally {
    limit.end();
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
