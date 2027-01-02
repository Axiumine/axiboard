// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing a folder of the computer, by walking it with list-folders, with a new folder made on the way.
import type { FolderListing } from '@axiboard/shared/remote/dto-files';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';
import type { Choice, Dialogs } from '../../ui/contract';
import { act } from '../../ui/act';
import type { Link } from '../../link/link';
import { attempt } from '../attempt';

const HERE = 'here';
const UP = 'up';
const MAKE = 'make';
const TYPED = 't:';

const choicesOf = ({ path, parent, folders }: FolderListing): Choice[] => [{ id: HERE, title: `Use ${path}` }, ...(parent ? [{ id: UP, title: '.. (up)' }] : []), { id: MAKE, title: 'New folder…' }, ...folders.map((folder) => ({ id: `d:${folder.path}`, title: `${folder.name}/` }))];

/** Makes a folder inside `parent`; its path, or `parent` when it was not made. */
async function makeFolder(link: Link, dialogs: Dialogs, parent: string): Promise<string> {
  const name = (await dialogs.prompt({ title: 'New folder', label: `Inside ${parent}. A name such as docs`, verb: 'create' }))?.trim();
  if (!name) return parent;
  let made = parent;
  await attempt(dialogs, async () => {
    made = (await act(link, 'create-folder', parent, name)).path;
  });
  return made;
}

/** What a folder holds; null after saying, in the computer's words, why it cannot be read. */
async function listingOf(link: Link, dialogs: Dialogs, path: string | null | undefined): Promise<FolderListing | null> {
  let listing: FolderListing | null = null;
  await attempt(dialogs, async () => {
    const answer = await link.request('list-folders', ...(path ? ([path] as const) : ([] as const)));
    if (!answer.error) listing = answer;
    return answer;
  });
  return listing;
}

/** A path written in the filter, whole or from the home folder, as one pastes it. */
const typedPath = (text: string): Choice | null => (isAbsolute(text) || text === '~' || text.startsWith('~/') ? { id: `${TYPED}${text}`, title: `Use ${text}` } : null);

/** The computer takes whole paths only. */
const whole = (path: string): string => (path.startsWith('~') ? `${homedir()}${path.slice(1)}` : path);

/** Where a choice that walks leads. */
async function nextOf(link: Link, dialogs: Dialogs, picked: string, shown: FolderListing): Promise<string | null | undefined> {
  if (picked === UP) return shown.parent;
  if (picked === MAKE) return makeFolder(link, dialogs, shown.path);
  return picked.slice(2);
}

/** The folder the user walks to, or writes; null when they leave. `from` is where the walk starts, the home folder without it. */
export async function pickFolder(link: Link, dialogs: Dialogs, from?: string): Promise<string | null> {
  let shown = await listingOf(link, dialogs, from);
  while (shown) {
    const picked = await dialogs.pick({ title: shown.path, choices: choicesOf(shown), typed: typedPath });
    if (picked === null) return null;
    if (picked === HERE) return shown.path;
    if (picked.startsWith(TYPED)) {
      const written = await listingOf(link, dialogs, whole(picked.slice(TYPED.length)));
      if (written) return written.path;
    } else {
      // A folder that cannot be read leaves the walk where it was.
      shown = (await listingOf(link, dialogs, await nextOf(link, dialogs, picked, shown))) ?? shown;
    }
  }
  return null;
}
