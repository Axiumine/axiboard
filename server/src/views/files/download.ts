// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A copy of files of a project in a folder of this computer: what the phone app downloads. Read piece by piece, and
// nothing that is there already is written over.
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { topLevelPicks } from '@axiboard/shared/file-selection';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

/** At most this many files at once, what is in the folders ticked included. */
export const MAX_DOWNLOAD_FILES = 1000;

export interface DownloadItem {
  readonly relativePath: string;
  /** The folders it is kept in, under the destination. */
  readonly folders: readonly string[];
  readonly name: string;
}

interface Picked {
  readonly link: Link;
  readonly root: string;
  readonly max: number;
}

function add(items: DownloadItem[], item: DownloadItem, max: number): void {
  items.push(item);
  if (items.length > max) throw new Error(`That is more than ${max} files. Tick fewer, or folders further down.`);
}

async function addFolder({ link, root, max }: Picked, folder: FileEntry, items: DownloadItem[]): Promise<void> {
  const queue = [{ rel: folder.relativePath, folders: [folder.name] }];
  for (let at = 0; at < queue.length; at += 1) {
    const { rel, folders } = queue[at] as { rel: string; folders: string[] };
    const listing = await act(link, 'list-project-directory', root, rel);
    for (const child of listing.entries ?? []) {
      if (child.type === 'file') add(items, { relativePath: child.relativePath, name: child.name, folders }, max);
      else if (child.type === 'directory') queue.push({ rel: child.relativePath, folders: [...folders, child.name] });
    }
  }
}

/** The files the ticked entries stand for: a file, and everything in a folder. Links and special files stay behind. */
export async function downloadItems(picked: Omit<Picked, 'max'> & { max?: number }, entries: readonly FileEntry[]): Promise<DownloadItem[]> {
  const asked = { max: MAX_DOWNLOAD_FILES, ...picked };
  const byRel = new Map(entries.map((entry) => [entry.relativePath, entry]));
  const items: DownloadItem[] = [];
  for (const rel of topLevelPicks(byRel.keys())) {
    const entry = byRel.get(rel);
    if (entry?.type === 'file') add(items, { relativePath: rel, name: entry.name, folders: [] }, asked.max);
    else if (entry?.type === 'directory') await addFolder(asked, entry, items);
  }
  return items;
}

/** A new file of this name, or "name (2).ext" and so on when it is taken. */
async function newFile(folder: string, name: string): Promise<{ file: FileHandle; path: string }> {
  const extension = path.extname(name);
  const stem = name.slice(0, name.length - extension.length);
  for (let n = 1; ; n += 1) {
    const target = path.join(folder, n === 1 ? name : `${stem} (${n})${extension}`);
    try {
      return { file: await open(target, 'wx'), path: target };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

async function copyInto(file: FileHandle, link: Link, from: { root: string; relativePath: string }): Promise<void> {
  let offset = 0;
  let first: { size: number; modified: number } | null = null;
  for (;;) {
    const piece = await act(link, 'read-project-file-chunk', from.root, from.relativePath, offset);
    const { size = 0, modified = 0 } = piece;
    first ??= { size, modified };
    if (size !== first.size || modified !== first.modified) throw new Error('The file changed while it was copied.');
    const bytes = Buffer.from(piece.base64 ?? '', 'base64');
    await file.write(bytes);
    offset += bytes.length;
    if (offset >= size) return;
    if (!bytes.length) throw new Error('The file could not be read to its end.');
  }
}

/** Copies one file under `destination`; answers where. A copy that fails leaves nothing behind. */
export async function saveDownload(link: Link, root: string, ask: { item: DownloadItem; destination: string }): Promise<string> {
  const folder = path.join(ask.destination, ...ask.item.folders);
  await mkdir(folder, { recursive: true });
  const { file, path: target } = await newFile(folder, ask.item.name);
  try {
    await copyInto(file, link, { root, relativePath: ask.item.relativePath });
  } catch (error) {
    await rm(target, { force: true });
    throw error;
  } finally {
    await file.close();
  }
  return target;
}
