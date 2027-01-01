// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The web page of a folder's repository (on GitHub, GitLab or whichever host its remote is on). A server has no browser
// of the person's: the address is copied to their terminal's clipboard and shown as a link.
import type { Link } from '../../link/link';
import { addressOf } from '../overview/link-box';
import type { Deps } from '../sessions/session-actions';

/** '' for a folder whose repository has no such page, or that cannot be asked. */
export async function repoPageOf(link: Link, folder: string): Promise<string> {
  const answer = await link.computer('get-folder-repo-url', folder).catch(() => null);
  // The address is what the repository's remote says: others' text.
  return answer?.ok ? addressOf(answer.url ?? '') : '';
}

export async function copyRepoPage(deps: Deps, folder: string): Promise<void> {
  const url = await repoPageOf(deps.link, folder);
  if (!url) {
    deps.dialogs.notice('This folder’s repository has no web page to open.');
    return;
  }
  deps.copy?.(url);
  deps.dialogs.notice(url);
}
