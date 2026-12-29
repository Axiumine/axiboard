// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The env files a new worktree of a folder gets a copy of, as the phone app asks when a folder is attached.
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { pickMany } from '../forges/dialogs';

/**
 * What to add to attach-project-folder: the folder's usual files start ticked, and a folder without any asks nothing.
 * null when the user leaves the question.
 */
export async function askCopyEnv({ link, dialogs }: { link: Link; dialogs: Dialogs }, folder: string): Promise<{ copyEnv?: string[] } | null> {
  const listing = await act(link, 'list-folder-env-files', folder).catch(() => null);
  if (!listing?.files.length) return {};
  const choices = listing.files.map((file) => ({ id: file, title: file }));
  const chosen = await pickMany(dialogs, 'Copy env files to the worktree', choices, listing.defaults);
  return chosen ? { copyEnv: [...chosen] } : null;
}
