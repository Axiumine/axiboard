// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Choose a file…" for a terminal: a walk over the folders of the computer to one file, or its path written.
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import type { DirEntryAnswer } from '../../../../src/common/ipc/window-answers';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';

const UP = 'up';
const FOLDER = 'd:';
const FILE = 'f:';

/** A link is 'other' to the engine: what it leads to says whether it is a folder or a file, as a file dialog shows it. */
export async function followed(folder: string, entry: DirEntryAnswer): Promise<DirEntryAnswer> {
  if (entry.type !== 'other') return entry;
  const found = await stat(join(folder, entry.name)).catch(() => null);
  if (found?.isDirectory()) return { ...entry, type: 'directory' };
  return found?.isFile() ? { ...entry, type: 'file' } : entry;
}

async function entriesOf(link: Link, folder: string): Promise<DirEntryAnswer[] | null> {
  const answer = await link.computer('list-project-directory', folder, '');
  return answer?.ok ? await Promise.all(answer.entries.map((entry) => followed(folder, entry))) : null;
}

function choicesOf(folder: string, entries: readonly DirEntryAnswer[]): Choice[] {
  const up = dirname(folder) === folder ? [] : [{ id: UP, title: '.. (up)' }];
  const inside = entries.flatMap(({ name, type }): Choice[] => {
    if (type === 'directory') return [{ id: `${FOLDER}${join(folder, name)}`, title: `${name}/` }];
    return type === 'file' ? [{ id: `${FILE}${join(folder, name)}`, title: name }] : [];
  });
  return [...up, ...inside];
}

/** A path written in the filter, whole or from the home folder, as one pastes it. */
function typed(text: string): Choice | null {
  const whole = text.startsWith('~/') ? `${homedir()}${text.slice(1)}` : text;
  return isAbsolute(whole) ? { id: `${FILE}${whole}`, title: `Use ${whole}` } : null;
}

/** The file picked; null when the user leaves. The walk starts in the home folder. */
export async function pickFile(link: Link, dialogs: Dialogs, title: string): Promise<string | null> {
  let folder = (await link.request('list-folders')).path;
  let entries = await entriesOf(link, folder);
  for (;;) {
    const picked = await dialogs.pick({ title: `${title} · ${folder}`, choices: choicesOf(folder, entries ?? []), typed });
    if (picked === null) return null;
    if (picked.startsWith(FILE)) return picked.slice(FILE.length);
    const next = picked === UP ? dirname(folder) : picked.slice(FOLDER.length);
    const read = await entriesOf(link, next);
    // A folder that cannot be read leaves the walk where it was.
    if (read) [folder, entries] = [next, read];
    else dialogs.notice(`${next} cannot be read`, 'error');
  }
}
