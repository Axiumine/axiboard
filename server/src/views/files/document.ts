// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file the editor opens: read with its version, saved only over that version, or refused with the reason.
import { byteSize, parentRelative } from '@axiboard/shared/files-tree';
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';

/** A file of a project's folder, or one of the computer outside them (the Files tab's lists). */
export type FileRef = { readonly root: string; readonly path: string } | { readonly filePath: string };

export type OpenedDocument =
  /** `missing`: one to write that is not there yet; the first save makes it. */
  | { readonly kind: 'text'; readonly content: string; readonly version: string; readonly missing?: boolean }
  /** What the terminal cannot show: its name, type, size and path, and why. */
  | { readonly kind: 'refused'; readonly reason: string; readonly type: string; readonly size: number | null };

export type Saved = { readonly version: string } | { readonly changed: string };

export const refKey = (ref: FileRef): string => ('filePath' in ref ? ref.filePath : `${ref.root}\n${ref.path}`);
export const refPath = (ref: FileRef): string => ('filePath' in ref ? ref.filePath : `${ref.root}/${ref.path}`);
export const refName = (ref: FileRef): string => refPath(ref).split('/').pop() || refPath(ref);

const TYPES: Readonly<Record<string, string>> = { image: 'Picture', pdf: 'PDF document', pptx: 'PowerPoint presentation' };

/** The size of a project's file, from the listing of its folder: a refused read does not say it. */
async function sizeOf(link: Link, ref: FileRef): Promise<number | null> {
  if ('filePath' in ref) return null;
  const listing = await link.request('list-project-directory', ref.root, parentRelative(ref.path));
  return listing.entries?.find((entry) => entry.relativePath === ref.path)?.size ?? null;
}

const read = (link: Link, ref: FileRef): Promise<ProjectFile> => ('filePath' in ref ? link.request('read-listed-file', ref.filePath) : link.request('read-project-file', ref.root, ref.path));

function reasonFor(file: ProjectFile, size: number | null): string {
  if (file.code !== 'PREVIEW_UNAVAILABLE') return file.error ?? 'Could not open the file.';
  const large = size !== null && size > 2 * 1024 * 1024;
  return large ? `The file is larger than 2 MB (${byteSize(size)}).` : 'This is not a text file.';
}

/** The version of a file with nothing in it (the sha1 of no bytes). */
export const EMPTY_VERSION = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';

export async function openDocument(link: Link, ref: FileRef, { create = false }: { create?: boolean } = {}): Promise<OpenedDocument> {
  const file = await read(link, ref);
  if (create && !file.ok && file.code === 'ENOENT') return { kind: 'text', content: '', version: EMPTY_VERSION, missing: true };
  const type = TYPES[file.previewType ?? ''];
  if (file.ok && type) {
    const size = file.base64 === undefined ? await sizeOf(link, ref) : Buffer.byteLength(file.base64, 'base64');
    return { kind: 'refused', reason: 'The terminal cannot show this file.', type, size };
  }
  if (file.ok) return { kind: 'text', content: file.content ?? '', version: file.version ?? '' };
  if (file.code === 'ENOENT') throw new Error('The file is not there any more.');
  const size = await sizeOf(link, ref);
  return { kind: 'refused', reason: reasonFor(file, size), type: 'File', size };
}

/** Makes a file to write. One that is there already, from a save that stopped half way, stays as it is. */
export async function createDocument(link: Link, ref: FileRef): Promise<void> {
  if ('filePath' in ref) return;
  const folder = parentRelative(ref.path);
  await link.request('create-project-entry', ref.root, folder, ref.path.slice(folder ? folder.length + 1 : 0), 'file').catch(() => {});
}

/** Nothing is written when the file changed since `version`: the answer then has the version it has now. */
export async function saveDocument(link: Link, ref: FileRef, content: string, version: string): Promise<Saved> {
  const answer = (await ('filePath' in ref ? link.request('save-listed-file', ref.filePath, content, version) : link.request('save-project-file', ref.root, ref.path, content, version))) as {
    ok?: boolean;
    error?: string;
    code?: string;
    version?: string;
  };
  if (answer.code === 'CHANGED' && answer.version) return { changed: answer.version };
  if (!answer.ok || !answer.version) throw new Error(answer.error ?? 'The file was not saved.');
  return { version: answer.version };
}
