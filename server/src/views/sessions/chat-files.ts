// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that go with the message being written: their paths, kept with its draft (ui/drafts.ts). A file of this
// computer goes by its own path, and nothing is copied; a picture pasted into the terminal with no file behind it is saved
// with the session's attachments first, as the desktop's Chat does with a screenshot.
import { attachmentName, MAX_ATTACHMENT_BYTES, TOO_LARGE } from '@axiboard/shared/attachment-paste';
import { isList } from '@axiboard/shared/is-record';
import { statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { useState } from 'react';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { attempt } from '../../ui/attempt';
import { chatFiles, useDrafts, type Drafts } from '../../ui/drafts';
import { useStore } from '../../ui/store';

const isText = (value: unknown): value is string => typeof value === 'string';

/** The list a draft holds; nothing of one that cannot be read. */
export function pathsIn(kept: string): string[] {
  try {
    const read: unknown = JSON.parse(kept || '[]');
    return isList(read) ? read.filter(isText) : [];
  } catch {
    return [];
  }
}

/** Whether there is a file there; what cannot be looked at is none. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The path of a `file://` address; anything else, and an address that cannot be read, as it is. */
function plainPath(written: string): string {
  if (!written.startsWith('file://')) return written;
  try {
    return decodeURIComponent(written.slice('file://'.length));
  } catch {
    return written;
  }
}

/** A path as it was written: `~/x`, a `file://` address, or one from `folder`. */
export function fullPath(written: string, folder: string): string {
  const plain = plainPath(written);
  if (plain === '~' || plain.startsWith('~/')) return join(homedir(), plain.slice(2));
  return isAbsolute(plain) ? plain : resolve(folder || homedir(), plain);
}

interface Reading {
  readonly words: string[];
  word: string;
  /** The quote that is open, '' for none. */
  quote: string;
  escaped: boolean;
}

/** One character of a line outside any backslash. */
function readPlain(at: Reading, char: string): void {
  if (char === "'" || char === '"') at.quote = char;
  else if (char.trim()) at.word += char;
  else {
    at.words.push(at.word);
    at.word = '';
  }
}

function readQuoted(at: Reading, char: string): void {
  if (char === at.quote) at.quote = '';
  else at.word += char;
}

/** The words of a line as a shell reads them: quotes and backslashes keep a space in one. */
export function shellWords(line: string): string[] {
  const at: Reading = { words: [], word: '', quote: '', escaped: false };
  for (const char of line) {
    if (at.escaped) {
      at.word += char;
      at.escaped = false;
    } else if (char === '\\' && at.quote !== "'") at.escaped = true;
    else if (at.quote) readQuoted(at, char);
    else readPlain(at, char);
  }
  return [...at.words, at.word].filter(Boolean);
}

const PATH_START = ['/', '~/', 'file://'];

/** The files of a paste that is nothing but their paths, as a file dropped on the terminal arrives; else null. */
export function droppedFiles(pasted: string): string[] | null {
  const words = shellWords(pasted.trim());
  if (!words.length || !words.every((word) => PATH_START.some((start) => word.startsWith(start)))) return null;
  const paths = words.map((word) => fullPath(word, ''));
  return paths.every(isFile) ? paths : null;
}

export interface Pasted {
  readonly name: string;
  readonly bytes: Buffer;
}

const MAGIC = [
  { extension: 'png', starts: /^\u0089PNG/ },
  { extension: 'jpg', starts: /^\u00ff\u00d8\u00ff/ },
  { extension: 'gif', starts: /^GIF8/ },
  { extension: 'webp', starts: /^RIFF[\s\S]{4}WEBP/ },
] as const;

const DATA_PICTURE = /^data:image\/(?:png|jpeg|gif|webp);base64,/;

/** The picture a paste holds, as bytes or as a data address; null for any other paste. */
export function pastedPicture(bytes: Uint8Array): Pasted | null {
  const raw = Buffer.from(bytes);
  const head = raw.subarray(0, 40).toString('latin1');
  const address = DATA_PICTURE.exec(head)?.[0];
  const data = address === undefined ? raw : Buffer.from(raw.subarray(address.length).toString('latin1'), 'base64');
  const start = data.subarray(0, 12).toString('latin1');
  const found = MAGIC.find(({ starts }) => starts.test(start));
  return found ? { name: `pasted-image.${found.extension}`, bytes: data } : null;
}

/** Why a file cannot go with a message, or null. */
function refusalOf(path: string): string | null {
  // A new line or an escape in a pasted path would press Enter in the terminal, or end the paste.
  if (/\p{Cc}/u.test(path)) return `${basename(path)}: that file name cannot be sent`;
  return isFile(path) ? null : `${path}: there is no such file`;
}

export interface Attachments {
  readonly paths: readonly string[];
  /** Puts files of this computer with the message, as far as they can go. */
  readonly add: (paths: readonly string[]) => void;
  /** Saves a pasted picture and puts it with the message. */
  readonly save: (picture: Pasted) => Promise<boolean>;
  readonly remove: (path: string) => void;
  /** A pasted picture is still being saved. */
  readonly saving: boolean;
}

interface Session {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly sessionId: string;
}

function attachmentsOf(drafts: Drafts, { link, dialogs, sessionId }: Session): Omit<Attachments, 'saving'> {
  const key = chatFiles(sessionId);
  // Read anew at each change: a picture is saved while other files are added or removed.
  const now = (): string[] => pathsIn(drafts.read(key));
  const keep = (paths: readonly string[]): void => drafts.keep(key, paths.length ? JSON.stringify([...new Set(paths)]) : '');
  const add = (paths: readonly string[]): void => {
    const refused = paths.flatMap((path) => refusalOf(path) ?? []);
    if (refused.length) dialogs.notice(refused.join('. '), 'error');
    keep([...now(), ...paths.filter((path) => refusalOf(path) === null)]);
  };
  const save = ({ name, bytes }: Pasted): Promise<boolean> =>
    attempt(dialogs, async () => {
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error(`${name}: ${TOO_LARGE}`);
      const saved = await act(link, 'save-session-attachment', sessionId, attachmentName(name), bytes.toString('base64'));
      if (!saved.path) throw new Error('The computer did not save the file');
      keep([...now(), saved.path]);
    });
  return { paths: now(), add, save, remove: (path) => keep(now().filter((one) => one !== path)) };
}

export function useAttachments(session: Session): Attachments {
  const drafts = useDrafts();
  useStore(drafts.kept);
  const [saves, setSaves] = useState(0);
  const kept = attachmentsOf(drafts, session);
  const save = async (picture: Pasted): Promise<boolean> => {
    setSaves((was) => was + 1);
    const saved = await kept.save(picture);
    setSaves((was) => was - 1);
    return saved;
  };
  return { ...kept, save, saving: saves > 0 };
}

/** As many files of the session's folders as the choice offers at most. */
const MOST_FILES = 5000;

const TYPED_PATH = ['/', '~', './', '../', 'file://'];

/** Asks for a file to attach: one of the session's folders, or any path written; its full path, or null. */
export async function pickFile({ link, dialogs }: Omit<Session, 'sessionId'>, folders: readonly string[]): Promise<string | null> {
  const [folder = ''] = folders;
  const listed = await link.computer('list-project-file-names', [...folders]).catch(() => []);
  const choices = listed.flatMap((one) => one.files.map((rel) => ({ id: join(one.folder, rel), title: rel, detail: basename(one.folder) })));
  const typed = (text: string) => (TYPED_PATH.some((start) => text.startsWith(start)) ? { id: text, title: `Attach ${text}`, detail: 'the path as written' } : null);
  const picked = await dialogs.pick({ title: 'Attach a file (or write its path)', choices: choices.slice(0, MOST_FILES), typed });
  return picked === null ? null : fullPath(picked, folder);
}
