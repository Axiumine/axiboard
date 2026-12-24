// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ProjectFile } from '@axiboard/shared/remote/dto-files';

import { markStaleSessions } from '@/env/stale';
import { act } from '@/projects/queries';
import { request } from '@/store/connection';
import { readDocumentText, resolveDocument, writeDocumentText, describeDocument } from '../../modules/axiboard-documents';
import { baseName, parentOf } from './computer-path';
import { findLocalOpened, readCopy, writeCopy } from './local-opened';

/**
 * Where a file the viewer shows comes from: a project's folder on the computer
 * (read-project-file), a file of the computer's Files tab outside the projects,
 * which the computer lets the phone read and save one by one
 * (read-listed-file), or a file another app opened Axiboard with, on this
 * phone (the native module, and its copy when the original is out of reach).
 */
export type FileSource =
  /** `isNew`: one to write, that may not be there yet. It opens empty, and the first save makes it. */
  | { kind: 'project'; root: string; path: string; isNew?: boolean }
  | { kind: 'listed'; filePath: string }
  | { kind: 'local'; uri: string };

/** What reading a file gives; a local file also says whether it can be saved and whether it is the copy. */
export type SourceFile = ProjectFile & { canWrite?: boolean; fromCopy?: boolean };

/** The most text the viewer opens, as on the computer (MAX_PREVIEW_BYTES). */
export const MAX_TEXT_BYTES = 2 * 1024 * 1024;

const lastSegment = (filePath: string): string => baseName(filePath);
const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

/** The query key of the file: a project file keeps the key the rest of the app uses. */
export function sourceKey(source: FileSource): readonly unknown[] {
  if (source.kind === 'project') return [source.isNew ? 'new-file' : 'file', source.root, source.path];
  return source.kind === 'listed' ? ['listed-file', source.filePath] : ['local-file', source.uri];
}

export function sourceName(source: FileSource): string {
  if (source.kind === 'project') return lastSegment(source.path);
  if (source.kind === 'listed') return lastSegment(source.filePath);
  return findLocalOpened(source.uri)?.name || lastSegment(decodeURIComponent(source.uri));
}

/** The folder and path links of the file are read from (none for a file of this phone: its links stay as text). */
export function sourcePlace(source: FileSource): { root: string; path: string } {
  if (source.kind === 'project') return { root: source.root, path: source.path };
  if (source.kind === 'listed') return { root: parentOf(source.filePath), path: lastSegment(source.filePath) };
  return { root: '', path: sourceName(source) };
}

async function readLocal(uri: string): Promise<SourceFile> {
  const entry = findLocalOpened(uri);
  const reachable = await resolveDocument({ uri, bookmark: entry?.bookmark ?? null });
  if (reachable) {
    try {
      const document = await describeDocument(reachable);
      const content = await readDocumentText(reachable, MAX_TEXT_BYTES);
      return { ok: true, previewType: 'text', content, canWrite: document.canWrite, fromCopy: false, version: content };
    } catch (err: any) {
      if (err?.code === 'TOO_LARGE') return { ok: false, error: `The file is larger than ${MAX_TEXT_BYTES / (1024 * 1024)} MB` };
    }
  }
  const copy = entry ? readCopy(entry) : null;
  if (copy !== null) return { ok: true, previewType: 'text', content: copy, canWrite: false, fromCopy: true, version: copy };
  return { ok: false, error: 'The file is not there any more, and no copy of it was kept.' };
}

/** The version of a file with nothing in it (the sha1 of no bytes). */
const EMPTY_VERSION = 'da39a3ee5e6b4b0d3255bfef95601890afd80709';

type InProject = Extract<FileSource, { kind: 'project' }>;

async function readInProject({ root, path, isNew }: InProject): Promise<SourceFile> {
  const file = await request('read-project-file', [root, path]);
  return isNew && !file.ok && file.code === 'ENOENT' ? { ok: true, previewType: 'text', content: '' } : file;
}

export function readSource(source: FileSource): Promise<SourceFile> {
  if (source.kind === 'project') return readInProject(source);
  if (source.kind === 'listed') return request('read-listed-file', [source.filePath]);
  return readLocal(source.uri);
}

/** Whether the original is neither what was read (`read`) nor what is being saved; one that cannot be read says nothing. */
async function changedSince(uri: string, read: string, text: string): Promise<boolean> {
  try {
    const now = await readDocumentText(uri, MAX_TEXT_BYTES);
    return now !== read && now !== text;
  } catch (err: any) {
    // Grown past what is read: changed. Anything else is for the write to say.
    return err?.code === 'TOO_LARGE';
  }
}

async function saveLocal(uri: string, text: string, read?: string): Promise<void> {
  const entry = findLocalOpened(uri);
  const reachable = await resolveDocument({ uri, bookmark: entry?.bookmark ?? null });
  if (!reachable) throw coded('READ_ONLY', 'The original is out of reach: save a copy instead.');
  if (read !== undefined && await changedSince(reachable, read, text)) {
    throw coded('CHANGED', 'Another app changed this file since you opened it. Reload it and lose your edits, or overwrite it with your text?');
  }
  try {
    await writeDocumentText(reachable, text);
  } catch (err: any) {
    throw coded('READ_ONLY', err?.message || 'The app that opened this file does not let Axiboard save it.');
  }
  if (entry) writeCopy(entry, text);
}

async function saveInProject({ root, path, isNew }: InProject, text: string, version?: string): Promise<unknown> {
  let read = version;
  if (isNew && !version) {
    // Read as not there: it is made now. It can be there already, from a save that stopped half way: one with a text in it is not written over.
    await act('create-project-entry', [root, '', path, 'file']).catch(() => {});
    read = EMPTY_VERSION;
  }
  const saved = await act('save-project-file', [root, path, text, ...(read ? [read] : [])]);
  // A saved local.sh: the sessions already running keep the old environment (the Preload tab offers to restart them).
  markStaleSessions(root, path);
  return saved;
}

/**
 * Saves the text; with the version it was read at, nothing is written if it
 * changed since. A file of this phone then rejects with code CHANGED (its
 * version is the text read); one that cannot be written rejects with code
 * READ_ONLY: the viewer then offers to save a copy (saveLocalCopy).
 */
export function saveSource(source: FileSource, text: string, version?: string): Promise<unknown> {
  const withVersion = version ? [version] : [];
  if (source.kind === 'project') return saveInProject(source, text, version);
  if (source.kind === 'listed') return act('save-listed-file', [source.filePath, text, ...withVersion]);
  return saveLocal(source.uri, text, version);
}

/** The text in the phone's copy of the file, for "Save a copy": the uri to share, or null without a copy. */
export function saveLocalCopy(uri: string, text: string): string | null {
  const entry = findLocalOpened(uri);
  return entry ? writeCopy(entry, text) : null;
}
