// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A copy of files of a project in a folder of this computer: what the phone app downloads. Read piece by piece, and
// nothing that is there already is written over.
import { mkdir, open, rm, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { topLevelPicks } from '@axiboard/shared/file-selection';
import type { PreparedDownload } from '@axiboard/shared/remote/dto-downloads';
import type { FileChunk, FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import { isRecord } from '../../ui/record';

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
  // The walk adds to the queue it goes through.
  for (const { rel, folders } of queue) {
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
      if (!isRecord(error) || error.code !== 'EEXIST') throw error;
    }
  }
}

type ReadPiece = (offset: number) => Promise<FileChunk>;

async function copyInto(file: FileHandle, read: ReadPiece): Promise<void> {
  let offset = 0;
  let first: string | null = null;
  for (;;) {
    const piece = await read(offset);
    const size = piece.size ?? 0;
    const state = `${size} ${piece.modified ?? 0}`;
    first ??= state;
    if (state !== first) throw new Error('The file changed while it was copied.');
    const bytes = Buffer.from(piece.base64 ?? '', 'base64');
    await file.write(bytes);
    offset += bytes.length;
    if (offset >= size) return;
    if (!bytes.length) throw new Error('The file could not be read to its end.');
  }
}

/** Writes what `read` gives to a new file in `folder`; answers where. A copy that fails leaves nothing behind. */
async function saveTo(folder: string, name: string, read: ReadPiece): Promise<string> {
  await mkdir(folder, { recursive: true });
  const { file, path: target } = await newFile(folder, name);
  try {
    await copyInto(file, read);
  } catch (error) {
    await rm(target, { force: true });
    throw error;
  } finally {
    await file.close();
  }
  return target;
}

/** Copies one file of a project under `destination`. */
export function saveDownload(link: Link, root: string, ask: { item: DownloadItem; destination: string }): Promise<string> {
  const { item, destination } = ask;
  return saveTo(path.join(destination, ...item.folders), item.name, (offset) => act(link, 'read-project-file-chunk', root, item.relativePath, offset));
}

/** Saves a file the engine wrote to be downloaded (prepare-actions-log and the like), then lets it go. */
export async function savePrepared(link: Link, prepared: PreparedDownload, destination: string): Promise<string> {
  if (!prepared.ok) throw new Error(prepared.error);
  try {
    return await saveTo(destination, path.basename(prepared.name), (offset) => act(link, 'read-download-chunk', prepared.download, offset));
  } finally {
    await link.request('discard-download', prepared.download).catch(() => {});
  }
}
