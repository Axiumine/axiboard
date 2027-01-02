// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the computer picked from a paired device, as the system's dialog picks one in the window: the folders and the
// files of a folder, by name alone, and the one that is added to the Files tab. Adding a file opens it to the devices, which
// read and save what that tab lists (remote-listed-files.ts): it is done on purpose, one file at a time, and never by pinning.
import fs from 'fs';
import path from 'path';
import type { FolderFilesListing } from '../../shared/src/remote/dto-files';
import { allow } from './remote-api';
import { isBool, isPath, optional } from './remote-checks';
import { listFoldersForPhone } from './remote-files';

/** More files than anybody looks through: a folder of a cache holds many thousands. */
const MOST_FILES = 2000;

async function isFile(entry: fs.Dirent, full: string): Promise<boolean> {
  if (!entry.isSymbolicLink()) return entry.isFile();
  // A link to a file is a file you can pick; one that leads nowhere is not.
  return fs.promises.stat(full).then(
    (found) => found.isFile(),
    () => false,
  );
}

/** The files of a folder by name, the hidden ones only when asked. */
async function filesOf(folder: string, hidden: boolean): Promise<Pick<FolderFilesListing, 'files' | 'isCut'>> {
  const entries = (await fs.promises.readdir(folder, { withFileTypes: true })).filter(({ name }) => hidden || !name.startsWith('.')).map((entry) => ({ entry, full: path.join(folder, entry.name) }));
  const are = await Promise.all(entries.map(({ entry, full }) => isFile(entry, full)));
  const files = entries
    .filter((_, at) => are[at])
    .map(({ entry, full }) => ({ name: entry.name, path: full }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  return { files: files.slice(0, MOST_FILES), isCut: files.length > MOST_FILES };
}

/** A folder (home by default) with its folders and its files, or why it cannot be read. */
export async function listFolderFiles(dir?: string, hidden = false): Promise<FolderFilesListing | { error: string }> {
  const listing = await listFoldersForPhone(dir, { hidden });
  return 'error' in listing ? listing : { ...listing, ...(await filesOf(listing.path, hidden)) };
}

allow('list-folder-files', [optional(isPath), optional(isBool)], { run: (_client: unknown, dir?: string | null, hidden?: boolean | null) => listFolderFiles(dir ?? undefined, hidden === true) });
// Main makes it, beside the other changes to the Files tab (app/phone-methods.ts).
allow('add-opened-file', [isPath], { local: true });
