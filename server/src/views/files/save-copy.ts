// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save a copy: asks for a folder of this computer, then writes into it. For the files of a project, and for what the
// engine prepares to be downloaded (the logs and artifacts of the forges).
import os from 'node:os';
import path from 'node:path';
import type { PreparedDownload } from '@axiboard/shared/remote/dto-downloads';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import { downloadItems, saveDownload, savePrepared } from './download';
import type { Explorer } from './tree-commands';

/** A folder as written, with `~` for the home folder. */
export const folderOf = (written: string, home = os.homedir()): string => path.resolve(home, written === '~' ? home : written.replace(/^~\//, `${home}/`));

/** null when the user leaves the question. */
export async function askDestination(dialogs: Dialogs): Promise<string | null> {
  const written = await dialogs.prompt({ title: 'Save a copy', verb: 'save', label: 'Folder on this computer', initial: path.join(os.homedir(), 'Downloads') });
  return written?.trim() ? folderOf(written.trim()) : null;
}

/** One file the engine prepares: asks where, has it made, saves it and says where it is. */
export async function saveAsked({ link, dialogs }: { link: Link; dialogs: Dialogs }, prepare: () => Promise<PreparedDownload>): Promise<void> {
  const destination = await askDestination(dialogs);
  if (!destination) return;
  try {
    dialogs.notice(`Saved to ${await savePrepared(link, await prepare(), destination)}`);
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}

export async function saveCopies({ link, dialogs, root }: Pick<Explorer, 'link' | 'dialogs' | 'root'>, entries: readonly FileEntry[]): Promise<void> {
  if (!entries.length) return;
  const destination = await askDestination(dialogs);
  if (!destination) return;
  try {
    const items = await downloadItems({ link, root }, entries);
    for (const item of items) await saveDownload(link, root, { item, destination });
    dialogs.notice(`Saved ${items.length} ${items.length === 1 ? 'file' : 'files'} to ${destination}`);
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}
