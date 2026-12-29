// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull, push and fetch of one repository from the Changes view.
import { PULL_ACTION_ID } from '@axiboard/shared/git-answers';
import { expectedBranch, pullError } from '@axiboard/shared/git-commit';
import { pushAction } from '@axiboard/shared/git-graph-actions';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import { sliceInfo } from '@axiboard/shared/git-multi-history';
import type { Repository } from '@axiboard/shared/remote/dto-git';
import type { Vcs } from '@axiboard/shared/vcs-id';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { attempt, refused } from './failure';
import type { Runner } from './runner';

export interface Sync {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly id: string;
  readonly vcs: Vcs;
  readonly runner: Runner;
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

/** How the branch checked out is pushed: to the remote it tracks, else to the default one, which it then tracks. */
export async function push(sync: Sync, repo: Repository): Promise<void> {
  const { link, dialogs, id, vcs, runner } = sync;
  const branch = repo.branch;
  if (repo.detached || !branch) {
    dialogs.notice('No branch is checked out here: nothing to push', 'error');
    return;
  }
  await attempt(dialogs, 'Push', async () => {
    const graph = refused(await link.request('get-project-git-graph', id, repo.path, { limit: 1 }));
    const remotes = (await link.request('get-git-graph-remotes', id, repo.path)).remotes ?? [];
    const action = pushAction(
      branch,
      sliceInfo(graph).upstreams[branch],
      remotes.map((remote) => remote.name),
      vcs === 'hg',
    );
    if (!action) throw new Error('This repository has no remote');
    await runner.act(repo.path, action);
  });
}

export async function fetchAll({ link, id, runner }: Sync, repo: Repository): Promise<void> {
  const answer = (await link.request('get-git-graph-repo-config', id, repo.path).catch(() => null)) as { config?: RepoConfig } | null;
  const params = { prune: answer?.config?.['fetchAndPrune'] === true, pruneTags: answer?.config?.['fetchAndPruneTags'] === true };
  await runner.act(repo.path, { label: 'Fetch', actionId: 'fetchAllRemotes', params });
}
