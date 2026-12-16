// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Directory, File, Paths } from 'expo-file-system';

import { loadPrefs, savePrefs } from '@/store/prefs';
import type { OpenedDocument } from '../../modules/axiboard-documents';

// The files other apps opened Axiboard with, most recent first: the Files tab's
// "On this phone". Each keeps a copy of its text in the app's folder, so it
// still opens when the original is gone or the other app's permission ended.

export type LocalOpened = {
  uri: string;
  name: string;
  openedAt: string;
  /** iOS: the original, to reach it again after a restart. */
  bookmark: string | null;
  /** Android: the permission outlives this run of the app. */
  persisted: boolean;
  /** The file:// URI of the copy. */
  copy: string;
};

export const MAX_LOCAL_OPENED = 200;
export const LOCAL_OPENED_PREF = 'localOpened';

function hash8(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

/** The copy's file name: one per uri, with the file's own name readable. */
export function copyFileName(uri: string, name: string): string {
  return `${hash8(uri)}-${name.replace(/[\\/:*?"<>|]/g, '_')}`;
}

export function addLocalOpened(list: readonly LocalOpened[], entry: LocalOpened): LocalOpened[] {
  return [entry, ...list.filter((e) => e.uri !== entry.uri)].slice(0, MAX_LOCAL_OPENED);
}

export function removeLocalOpened(list: readonly LocalOpened[], uri: string): LocalOpened[] {
  return list.filter((e) => e.uri !== uri);
}

const isEntry = (value: unknown): value is LocalOpened => {
  const e = value as LocalOpened;
  return !!e && typeof e === 'object' && typeof e.uri === 'string' && typeof e.name === 'string'
    && typeof e.openedAt === 'string' && !Number.isNaN(Date.parse(e.openedAt)) && typeof e.copy === 'string'
    && (e.bookmark === null || typeof e.bookmark === 'string') && typeof e.persisted === 'boolean';
};

export function loadLocalOpened(): LocalOpened[] {
  const saved = loadPrefs()[LOCAL_OPENED_PREF];
  return Array.isArray(saved) ? saved.filter(isEntry).slice(0, MAX_LOCAL_OPENED) : [];
}

export function saveLocalOpened(list: readonly LocalOpened[]): void {
  savePrefs({ [LOCAL_OPENED_PREF]: list });
}

/** The entry of `uri` in the history, if any. */
export function findLocalOpened(uri: string): LocalOpened | undefined {
  return loadLocalOpened().find((e) => e.uri === uri);
}

/** Keeps a copy of the text and puts the file at the top of the history. */
export async function rememberLocalDocument(document: OpenedDocument, text: string, now: Date): Promise<LocalOpened> {
  const folder = new Directory(Paths.document, 'opened');
  if (!folder.exists) folder.create({ intermediates: true });
  const copy = new File(folder, copyFileName(document.uri, document.name));
  if (!copy.exists) copy.create();
  copy.write(text);
  const entry: LocalOpened = {
    uri: document.uri,
    name: document.name,
    openedAt: now.toISOString(),
    bookmark: document.bookmark,
    persisted: document.persisted,
    copy: copy.uri,
  };
  saveLocalOpened(addLocalOpened(loadLocalOpened(), entry));
  return entry;
}

/** Writes the text into the copy (a save that could not reach the original), and returns its uri. */
export function writeCopy(entry: LocalOpened, text: string): string {
  const copy = new File(entry.copy);
  if (!copy.exists) copy.create({ intermediates: true });
  copy.write(text);
  return copy.uri;
}

/** The copy's text, or null when there is none. */
export function readCopy(entry: LocalOpened): string | null {
  try {
    const copy = new File(entry.copy);
    return copy.exists ? copy.textSync() : null;
  } catch {
    return null;
  }
}
