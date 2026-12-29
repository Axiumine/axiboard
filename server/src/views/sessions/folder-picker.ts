// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Choosing a folder of the computer, by walking it with list-folders, with a new folder made on the way.
import type { FolderListing } from '@axiboard/shared/remote/dto-files';
import type { Choice, Dialogs } from '../../ui/contract';
import { act } from '../../ui/act';
import type { Link } from '../../link/link';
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

/** The folder the user walks to; null when they leave. `from` is where the walk starts, the home folder without it. */
export async function pickFolder(link: Link, dialogs: Dialogs, from?: string): Promise<string | null> {
  let at = from;
  for (;;) {
    let listing: FolderListing;
    try {
      listing = await link.request('list-folders', ...(at ? ([at] as const) : ([] as const)));
    } catch (error) {
      dialogs.notice(error instanceof Error ? error.message : String(error), 'error');
      return null;
    }
    if (listing.error) dialogs.notice(listing.error, 'error');
    const picked = await dialogs.pick({ title: listing.path, choices: choicesOf(listing) });
    if (picked === null) return null;
    if (picked === HERE) return listing.path;
    if (picked === UP) at = listing.parent ?? undefined;
    else if (picked === MAKE) at = await makeFolder(link, dialogs, listing.path);
    else at = picked.slice(2);
  }
}
