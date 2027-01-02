// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new untitled file, as the desktop's: written with no name, asked where to go when it is saved. Here its text is kept
// as a draft under the name it would have, in the folder the user is in, so that it is never lost.
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { isRecord } from '../../ui/record';
import { listDrafts } from './editor-drafts';

/** The most names tried: a folder that answers to all of them is not one to write in. */
const MOST_NAMES = 1000;

/** Whether something is at a path, or may be: only "not there" says it is free. */
async function isThere(link: Link, path: string): Promise<boolean> {
  const read: unknown = await link.computer('read-file-for-panel', path);
  return !isRecord(read) || read['code'] !== 'ENOENT';
}

/** The first `Untitled-N.md` of a folder that no file, no draft and no tab has. */
export async function untitledIn(link: Link, folder: string, taken: ReadonlySet<string>): Promise<string> {
  const drafts = new Set((await listDrafts(link)).map((draft) => draft.filePath));
  for (let n = 1; n <= MOST_NAMES; n += 1) {
    const path = join(folder, `Untitled-${n}.md`);
    if (!taken.has(path) && !drafts.has(path) && !(await isThere(link, path))) return path;
  }
  throw new Error(`No name is free for a new file in ${folder}`);
}

/** What was typed as a path: `~` is the home folder, and a name alone is in `folder`. */
function typedPath(typed: string, folder: string): string {
  const text = typed.trim();
  return resolve(folder, text === '~' || text.startsWith('~/') ? homedir() + text.slice(1) : text);
}

interface Written {
  readonly ok: boolean;
  readonly changed: string | null;
  readonly error: string;
}

async function write(link: Link, path: string, content: string, options: { create?: boolean; expectedVersion?: string }): Promise<Written> {
  const given: unknown = await link.computer('save-file-for-panel', path, content, options);
  const { ok, code, version, error } = isRecord(given) ? given : {};
  return { ok: ok === true, changed: code === 'CHANGED' && typeof version === 'string' ? version : null, error: typeof error === 'string' ? error : 'The file was not saved.' };
}

/** Asks where to save an untitled file and writes it there; answers the path, or null when nothing was saved. */
export async function saveAs({ link, dialogs }: { link: Link; dialogs: Dialogs }, path: string, content: string): Promise<string | null> {
  const typed = await dialogs.prompt({ title: 'Save As', label: 'Path of the file', verb: 'save', initial: path });
  if (!typed?.trim()) return null;
  const target = typedPath(typed, dirname(path));
  let written = await write(link, target, content, { create: true });
  if (written.changed !== null) {
    if (!(await dialogs.confirm({ title: 'Replace the file?', text: `${plainText(target)} is there already. Replace it with this text?`, yes: 'Replace', danger: true }))) return null;
    written = await write(link, target, content, { expectedVersion: written.changed });
  }
  if (written.ok) return target;
  dialogs.notice(written.error, 'error');
  return null;
}
