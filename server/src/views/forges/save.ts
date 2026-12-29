// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A log or an artifact saved on this computer: the engine writes the file as it does for a phone, and it is read here a
// piece at a time into the user's download folder. A file that is there already is never written over.
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import type { PreparedDownload } from '@axiboard/shared/remote/dto-downloads';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';

export const downloadFolder = (): string => process.env['XDG_DOWNLOAD_DIR'] ?? join(homedir(), 'Downloads');

const taken = (error: unknown): boolean => error instanceof Error && 'code' in error && error.code === 'EEXIST';

/** A new file named `name`, else "name (2)", "name (3)"…; the name keeps no folder of its own. */
async function create(folder: string, name: string): Promise<{ file: FileHandle; path: string }> {
  const clean = basename(name) || 'download';
  const extension = extname(clean);
  const stem = clean.slice(0, clean.length - extension.length);
  for (let at = 1; ; at += 1) {
    const path = join(folder, at === 1 ? clean : `${stem} (${at})${extension}`);
    try {
      return { file: await open(path, 'wx'), path };
    } catch (error) {
      if (!taken(error)) throw error;
    }
  }
}

async function fill(link: Link, download: string, size: number, file: FileHandle): Promise<void> {
  let offset = 0;
  while (offset < size) {
    const chunk = await link.request('read-download-chunk', download, offset);
    const bytes = Buffer.from(chunk.base64 ?? '', 'base64');
    if (chunk.ok === false || !bytes.length) throw new Error(chunk.error ?? 'The file stopped before its end.');
    await file.write(bytes);
    offset += bytes.length;
  }
}

/** Saves what the engine prepared, and says where it is. */
export async function save(link: Link, dialogs: Dialogs, prepare: () => Promise<PreparedDownload>): Promise<void> {
  dialogs.notice('Downloading…');
  try {
    const made = await prepare();
    if (!made.ok) throw new Error(made.error);
    try {
      const folder = downloadFolder();
      await mkdir(folder, { recursive: true });
      const { file, path } = await create(folder, made.name);
      try {
        await fill(link, made.download, made.size, file);
      } catch (error) {
        await rm(path, { force: true });
        throw error;
      } finally {
        await file.close();
      }
      dialogs.notice(`Saved ${path}`);
    } finally {
      await link.request('discard-download', made.download);
    }
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
  }
}
