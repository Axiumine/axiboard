// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project's repositories have on GitHub and GitLab. repo-parts.ts reads them, each by itself.
import type { PullItem, PullsSource } from '../../../../shared/src/overview/sources';
import type { MergeRequestRow } from '../../../../shared/src/remote/dto-gitlab';
import type { PullRequest } from '../../../../shared/src/remote/dto-review';
import { fieldsOf } from '../../../common/unknown-values';
import { listIn, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';

type Ask = ReadTools['ask'];
type Pulls = PartRead<PullItem>;

/** Pages of 30 merge requests, as the GitLab view lists them; `total` counts those that come after. */
const MAX_PAGES = 10;

const countIn = (value: unknown, listed: number): number => (typeof value === 'number' ? Math.max(value, listed) : listed);

const ofGitHub = (repoPath: string, pull: PullRequest): PullItem => ({
  service: 'github', repoPath, number: pull.number, title: pull.title, author: pull.author, draft: pull.isDraft, review: pull.reviewDecision, checks: pull.checks,
  additions: pull.additions, deletions: pull.deletions, updatedAt: pull.updatedAt ?? null,
});

async function pullsOfGitHub(ask: Ask, projectId: string, { path }: OverviewRepo): Promise<Pulls> {
  const { items, totalCount } = fieldsOf(await ask<unknown>('get-pull-requests', projectId, path));
  const listed = (listIn(items, 'the pull requests') as PullRequest[]).map(pull => ofGitHub(path, pull));
  return { items: listed, total: countIn(totalCount, listed.length) };
}

/** A pipeline's status in the words GitHub has for a commit's checks; one that was skipped or canceled says nothing. */
function checksOf(status: string | undefined): PullItem['checks'] {
  if (status === undefined || ['skipped', 'canceled', 'canceling'].includes(status)) return null;
  if (status === 'success') return 'SUCCESS';
  return status === 'failed' ? 'FAILURE' : 'PENDING';
}

function reviewOf({ approval, mergeability }: MergeRequestRow): PullItem['review'] {
  if (mergeability.code === 'requested_changes') return 'CHANGES_REQUESTED';
  if (approval?.approved) return 'APPROVED';
  return approval && approval.left > 0 ? 'REVIEW_REQUIRED' : null;
}

/** GitLab's list does not say how many lines a merge request changes. */
const ofGitLab = (repoPath: string, row: MergeRequestRow): PullItem => ({
  service: 'gitlab', repoPath, number: row.iid, title: row.title, author: row.author.username, draft: row.draft, review: reviewOf(row), checks: checksOf(row.pipeline?.status),
  additions: null, deletions: null, updatedAt: row.updatedAt,
});

async function pullsOfGitLab(ask: Ask, projectId: string, { path }: OverviewRepo): Promise<Pulls> {
  // By number: one that moves to the next page between two requests comes twice.
  const listed = new Map<number, PullItem>();
  let total = 0;
  let page: unknown = 1;
  for (let read = 0; typeof page === 'number' && read < MAX_PAGES; read += 1) {
    const answer = fieldsOf(await ask<unknown>('get-gitlab-merge-requests', projectId, path, { state: 'opened', page }));
    for (const row of listIn(answer['items'], 'the merge requests') as MergeRequestRow[]) listed.set(row.iid, ofGitLab(path, row));
    total = countIn(answer['total'], listed.size);
    page = answer['nextPage'];
  }
  return { items: [...listed.values()], total };
}

export const pullsReader: SourceReader<PullsSource, 'network'> = {
  kind: 'network',
  events: [],
  read: ({ id }, tools) => readParts<PullItem>(tools, {
    none: 'No GitHub repository in this project',
    services: {
      github: { read: (repo, ask) => pullsOfGitHub(ask, id, repo), signIn: 'Sign in to GitHub to see pull requests' },
      gitlab: { read: (repo, ask) => pullsOfGitLab(ask, id, repo), signIn: 'Sign in to GitLab to see merge requests' },
    },
  }),
};
