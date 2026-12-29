// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing a folder of the computer, by walking it with list-folders, with a new folder made on the way.
import type { FolderListing } from '@axiboard/shared/remote/dto-files';
import type { Choice, Dialogs } from '../../ui/contract';
import { act } from '../../ui/act';
import type { Link } from '../../link/link';
import { messageOf } from '../../ui/hooks';
import { attempt } from '../attempt';

const HERE = 'here';
const UP = 'up';
const MAKE = 'make';

const choicesOf = ({ path, parent, folders }: FolderListing): Choice[] => [{ id: HERE, title: `Use ${path}` }, ...(parent ? [{ id: UP, title: '.. (up)' }] : []), { id: MAKE, title: 'New folder…' }, ...folders.map((folder) => ({ id: `d:${folder.path}`, title: `${folder.name}/` }))];

/** Makes a folder inside `parent`; its path, or `parent` when it was not made. */
async function makeFolder(link: Link, dialogs: Dialogs, parent: string): Promise<string> {
  const name = (await dialogs.prompt({ title: 'New folder', label: `Inside ${parent}` }))?.trim();
  if (!name) return parent;
  let made = parent;
  await attempt(dialogs, async () => {
    made = (await act(link, 'create-folder', parent, name)).path;
  });
  return made;
}

/** What a folder holds; null after saying why it cannot be read. */
async function listingOf(link: Link, dialogs: Dialogs, path: string | null | undefined): Promise<FolderListing | null> {
  try {
    const listing = await link.request('list-folders', ...(path ? ([path] as const) : ([] as const)));
    if (listing.error) dialogs.notice(listing.error, 'error');
    return listing;
  } catch (error) {
    dialogs.notice(messageOf(error), 'error');
    return null;
  }
}

/** The folder the user walks to; null when they leave. `from` is where the walk starts, the home folder without it. */
export async function pickFolder(link: Link, dialogs: Dialogs, from?: string): Promise<string | null> {
  let at: string | null | undefined = from;
  for (;;) {
    const listing = await listingOf(link, dialogs, at);
    if (!listing) return null;
    const picked = await dialogs.pick({ title: listing.path, choices: choicesOf(listing) });
    if (picked === null) return null;
    if (picked === HERE) return listing.path;
    if (picked === UP) at = listing.parent;
    else if (picked === MAKE) at = await makeFolder(link, dialogs, listing.path);
    else at = picked.slice(2);
  }
}
