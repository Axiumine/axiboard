// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file the editor opens: read with its version, saved only over that version, or refused with the reason.
import { byteSize, parentRelative } from '@axiboard/shared/files-tree';
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { isRecord } from '../../ui/record';

/**
 * A file of a project's folder, or one of the computer outside them: of the Files tab's lists, or, with `anyPath`, any
 * file, as the desktop's viewer beside a terminal reads it (a link of a terminal, a file an agent opened).
 */
export type FileRef = { readonly root: string; readonly path: string } | { readonly filePath: string; readonly anyPath?: boolean };

export type OpenedDocument =
  /** `missing`: one to write that is not there yet; the first save makes it. */
  | { readonly kind: 'text'; readonly content: string; readonly version: string; readonly missing?: boolean }
  /**
   * What is no text to edit: its name, type, size and path, and why. A picture also brings its bytes, to be drawn, and a
   * document for the preview of its text (preview/document-view.tsx).
   */
  | { readonly kind: 'refused'; readonly reason: string; readonly type: string; readonly size: number | null; readonly picture?: string; readonly document?: { readonly kind: 'pdf' | 'pptx'; readonly base64: string } };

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

const PREVIEWS: readonly unknown[] = ['text', 'html', 'image', 'pdf', 'pptx'];

const isPreview = (value: unknown): value is NonNullable<ProjectFile['previewType']> => PREVIEWS.includes(value);

/** What the computer's own read answers, typed as a phone's answer is. */
function asProjectFile(answer: unknown): ProjectFile {
  const given = isRecord(answer) ? answer : {};
  const { previewType, error, code, content, base64, version } = given;
  return {
    ok: given['ok'] === true,
    ...(isPreview(previewType) ? { previewType } : {}),
    ...(typeof error === 'string' ? { error } : {}),
    ...(typeof code === 'string' ? { code } : {}),
    ...(typeof content === 'string' ? { content } : {}),
    ...(typeof base64 === 'string' ? { base64 } : {}),
    ...(typeof version === 'string' ? { version } : {}),
  };
}

const readAnyPath = async (link: Link, filePath: string): Promise<ProjectFile> => asProjectFile(await link.computer('read-file-for-panel', filePath));

/** A phone takes a picture or a document of 8 MB at most (remote-files.ts), the computer's viewer one of 32 MB. */
const TOO_LARGE_FOR_A_PHONE = 'File is too large to send to the phone';

async function read(link: Link, ref: FileRef): Promise<ProjectFile> {
  if ('filePath' in ref && ref.anyPath) return readAnyPath(link, ref.filePath);
  const file = await ('filePath' in ref ? link.request('read-listed-file', ref.filePath) : link.request('read-project-file', ref.root, ref.path));
  return file.error === TOO_LARGE_FOR_A_PHONE ? await readAnyPath(link, refPath(ref)) : file;
}

const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico|avif)$/i;
const DOCUMENT = /\.(?:pdf|pptx)$/i;
const MB = 1024 * 1024;

/** Why a file is not shown, with the limit of its own kind (project-files.ts). */
function reasonFor(ref: FileRef, file: ProjectFile, size: number | null): string {
  if (file.code !== 'PREVIEW_UNAVAILABLE') return file.error ?? 'Could not open the file.';
  const picture = PICTURE.test(refName(ref));
  const limit = picture || DOCUMENT.test(refName(ref)) ? 32 : 2;
  const large = file.error === 'File is too large to preview' || (size !== null && size > limit * MB);
  if (!large) return 'This is not a text file.';
  const said = size === null ? '' : ` (${byteSize(size)})`;
  return `The ${picture ? 'picture' : 'file'} is larger than ${limit} MB${said}.`;
}

/** The version of a file with nothing in it (the sha1 of no bytes). */
export const EMPTY_VERSION = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';

/** The bytes a terminal can still make something of: a picture, or a document it reads the text of. */
function drawnFrom({ base64, previewType }: ProjectFile): Pick<Extract<OpenedDocument, { kind: 'refused' }>, 'picture' | 'document'> {
  if (base64 === undefined) return {};
  if (previewType === 'image') return { picture: base64 };
  // Of the types shown this way, what is no picture is a document.
  return { document: { kind: previewType === 'pptx' ? 'pptx' : 'pdf', base64 } };
}

/** A file that was read: its text, or what it is when a terminal cannot draw it. */
async function opened(link: Link, ref: FileRef, file: ProjectFile): Promise<OpenedDocument> {
  const type = TYPES[file.previewType ?? ''];
  if (!type) return { kind: 'text', content: file.content ?? '', version: file.version ?? '' };
  const size = file.base64 === undefined ? await sizeOf(link, ref) : Buffer.byteLength(file.base64, 'base64');
  return { kind: 'refused', reason: 'The terminal cannot show this file.', type, size, ...drawnFrom(file) };
}

export async function openDocument(link: Link, ref: FileRef, { create = false }: { create?: boolean } = {}): Promise<OpenedDocument> {
  const file = await read(link, ref);
  if (file.ok) return opened(link, ref, file);
  if (file.code === 'ENOENT') {
    if (create) return { kind: 'text', content: '', version: EMPTY_VERSION, missing: true };
    throw new Error('The file is not there any more.');
  }
  const size = await sizeOf(link, ref);
  return { kind: 'refused', reason: reasonFor(ref, file, size), type: 'File', size };
}

/** Makes a file to write. One that is there already, from a save that stopped half way, stays as it is. */
export async function createDocument(link: Link, ref: FileRef): Promise<void> {
  if ('filePath' in ref) return;
  const folder = parentRelative(ref.path);
  await link.request('create-project-entry', ref.root, folder, ref.path.slice(folder ? folder.length + 1 : 0), 'file').catch(() => {});
}

/** A text to write over the version read; `eolChosen` says that the user picked its kind of line end. */
interface Writing {
  readonly content: string;
  readonly version: string;
  readonly eolChosen?: boolean | undefined;
}

function write(link: Link, ref: FileRef, { content, version, eolChosen }: Writing): Promise<unknown> {
  // A phone's methods take no such word, and its editor offers no kind: it is saved as the window saves it.
  if (eolChosen) return link.computer('save-file-for-panel', refPath(ref), content, { expectedVersion: version, eolChosen: true });
  if (!('filePath' in ref)) return link.request('save-project-file', ref.root, ref.path, content, version);
  return ref.anyPath ? link.computer('save-file-for-panel', ref.filePath, content, { expectedVersion: version }) : link.request('save-listed-file', ref.filePath, content, version);
}

/** What a save answered: the new version, or the one the file has now; anything else is why it did not go. */
function savedFrom(given: unknown): Saved {
  const answer = isRecord(given) ? given : {};
  const { code, error, ok } = answer;
  const saved = typeof answer.version === 'string' ? answer.version : '';
  if (code === 'CHANGED' && saved) return { changed: saved };
  if (ok !== true || !saved) throw new Error(typeof error === 'string' ? error : 'The file was not saved.');
  return { version: saved };
}

/** Nothing is written when the file changed since `version`: the answer then has the version it has now. */
export const saveDocument = async (link: Link, ref: FileRef, { content, version, eolChosen }: Writing): Promise<Saved> => savedFrom(await write(link, ref, { content, version, eolChosen }));

/** A file of the computer that is gone, made again with this text, as the desktop's viewer does. */
export const remakeDocument = async (link: Link, filePath: string, content: string): Promise<Saved> => savedFrom(await link.computer('save-file-for-panel', filePath, content, { create: true }));
