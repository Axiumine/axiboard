// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save a copy: the ticked files and folders into a folder of this computer.
import os from 'node:os';
import path from 'node:path';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import { messageOf } from '../../ui/hooks';
import { downloadItems, saveDownload } from './download';
import type { Explorer } from './tree-commands';

/** A folder as written, with `~` for the home folder. */
export const folderOf = (written: string, home = os.homedir()): string => path.resolve(home, written === '~' ? home : written.replace(/^~\//, `${home}/`));

export async function saveCopies({ link, dialogs, root }: Explorer, entries: readonly FileEntry[]): Promise<boolean> {
  if (!entries.length) return false;
  const written = await dialogs.prompt({ title: 'Save a copy', label: 'Folder on this computer', initial: path.join(os.homedir(), 'Downloads') });
  if (!written?.trim()) return false;
  const destination = folderOf(written.trim());
  try {
    const items = await downloadItems({ link, root }, entries);
    for (const item of items) await saveDownload(link, root, { item, destination });
    dialogs.notice(`Saved ${items.length} ${items.length === 1 ? 'file' : 'files'} to ${destination}`);
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
  return false;
}
