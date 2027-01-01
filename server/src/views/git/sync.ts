// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull, push and fetch of one repository, from the History and the Changes. A push asks first, with the desktop's Push
// Branch dialog.
import { PULL_ACTION_ID } from '@axiboard/shared/git-answers';
import { expectedBranch, pullError } from '@axiboard/shared/git-commit';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { actsOn } from './acts';
import { pushDialog } from './branch-dialogs';
import { attempt } from './failure';
import { readRemoteFacts, remotesOf } from './menu-facts';
import type { Runner } from './runner';
import type { ActionSlot } from './use-action-slot';

export interface Sync {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly vcs: Vcs;
  readonly runner: Runner;
  readonly slot: ActionSlot;
  readonly copy: (text: string) => unknown;
}

export async function pull({ link, id, runner }: Sync, repo: Repository): Promise<void> {
  await runner.track({
    label: 'Pull',
    actionId: PULL_ACTION_ID,
    folder: repo.path,
    run: async () => {
      const error = pullError(await link.request('pull-project-git-branch', id, repo.path, expectedBranch(repo)));
      if (error) throw new Error(error);
    },
  });
}

/** The Push Branch dialog of the branch checked out. `where` names the repository, with several shown. */
export async function push({ link, dialogs, id, vcs, runner, slot, copy }: Sync, repo: Repository, where = ''): Promise<void> {
  const { branch, path: folder } = repo;
  if (repo.detached || !branch) {
    dialogs.notice('No branch is checked out here: nothing to push', 'error');
    return;
  }
  await attempt(dialogs, 'Push', async () => {
    const asked = { link, id, folder, hg: vcs === 'hg' };
    const facts = await readRemoteFacts(asked, remotesOf(asked));
    if (!facts.remotes.length) throw new Error('This repository has no remote');
    const dialog = pushDialog(facts, branch, where);
    slot.show(dialog, actsOn({ link, dialogs, runner, copy, id, folder, seen: { branch, head: repo.head ?? '' } }, dialog.yes));
  });
}

export async function fetchAll({ link, id, runner }: Sync, repo: Repository): Promise<void> {
  const answer = await link.request('get-git-graph-repo-config', id, repo.path).catch(() => null);
  const params = { prune: answer?.config?.['fetchAndPrune'] === true, pruneTags: answer?.config?.['fetchAndPruneTags'] === true };
  await runner.act({ folder: repo.path, label: 'Fetch', actionId: 'fetchAllRemotes', params });
}
