// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Choose files…" for a terminal: a walk over the folders of the computer that ticks files, several of them, as the
// desktop's dialog takes them.
import { stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { DirEntryAnswer } from '../../../../src/common/ipc/window-answers';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';

const DONE = 'done';
const UP = 'up';
const FILE = 'f:';

interface Asking {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

/** Where the walk is, and the row the cursor stays on. */
interface Walk {
  readonly folder: string;
  readonly entries: readonly DirEntryAnswer[];
  readonly at: string;
}

/** A link is 'other' to the engine: what it leads to says whether it is a folder or a file, as a file dialog shows it. */
async function followed(folder: string, entry: DirEntryAnswer): Promise<DirEntryAnswer> {
  if (entry.type !== 'other') return entry;
  const found = await stat(join(folder, entry.name)).catch(() => null);
  if (found?.isDirectory()) return { ...entry, type: 'directory' };
  return found?.isFile() ? { ...entry, type: 'file' } : entry;
}

async function entriesOf({ link, dialogs }: Asking, folder: string): Promise<readonly DirEntryAnswer[] | null> {
  const answer = await link.computer('list-project-directory', folder, '');
  if (answer?.ok) return Promise.all(answer.entries.map((entry) => followed(folder, entry)));
  dialogs.notice(`${folder} cannot be read`, 'error');
  return null;
}

function choicesOf({ folder, entries }: Walk, chosen: ReadonlySet<string>): Choice[] {
  const up = dirname(folder) === folder ? [] : [{ id: UP, title: '.. (up)' }];
  const inside = entries.flatMap(({ name, type }): Choice[] => {
    const path = join(folder, name);
    if (type === 'directory') return [{ id: `d:${path}`, title: `${name}/` }];
    const box = chosen.has(path) ? '[x]' : '[ ]';
    return type === 'file' ? [{ id: `${FILE}${path}`, title: `${box} ${name}` }] : [];
  });
  return [{ id: DONE, title: `Done (${chosen.size} ticked)` }, ...up, ...inside];
}

/** Where the walk is after a choice: a folder that cannot be read leaves it where it was. */
async function after(asking: Asking, walk: Walk, picked: string): Promise<Walk> {
  if (picked.startsWith(FILE)) return { ...walk, at: picked };
  const folder = picked === UP ? dirname(walk.folder) : picked.slice(2);
  const entries = await entriesOf(asking, folder);
  return entries ? { folder, entries, at: DONE } : walk;
}

function tick(chosen: Set<string>, picked: string): void {
  if (!picked.startsWith(FILE)) return;
  const path = picked.slice(FILE.length);
  if (!chosen.delete(path)) chosen.add(path);
}

/** The paths ticked; null when the user leaves. The walk starts in the home folder. */
export async function pickFiles(link: Link, dialogs: Dialogs): Promise<string[] | null> {
  const asking = { link, dialogs };
  const { path } = await link.request('list-folders');
  const entries = await entriesOf(asking, path);
  if (!entries) return null;
  const chosen = new Set<string>();
  let walk: Walk = { folder: path, entries, at: DONE };
  for (;;) {
    const picked = await dialogs.pick({ title: walk.folder, choices: choicesOf(walk, chosen), initial: walk.at });
    if (picked === null) return null;
    if (picked === DONE) return [...chosen];
    tick(chosen, picked);
    walk = await after(asking, walk, picked);
  }
}
