// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project's repositories have on GitHub and GitLab. repo-parts.ts reads them, each by itself.
import type { PullItem, PullsSource } from '../../../../shared/src/overview/sources';
import type { MergeRequestRow } from '../../../../shared/src/remote/dto-gitlab';
import type { PullRequest } from '../../../../shared/src/remote/dto-review';
import { fieldsOf } from '../../../common/unknown-values';
import { CHOSEN_REMOTE, listIn, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead } from '../repo-parts';

type Ask = ReadTools['ask'];
type Pulls = PartRead<PullItem>;

const countIn = (value: unknown, listed: number): number => (typeof value === 'number' ? Math.max(value, listed) : listed);

const ofGitHub = (repoPath: string, pull: PullRequest): PullItem => ({
  service: 'github', repoPath, number: pull.number, title: pull.title, author: pull.author, draft: pull.isDraft, review: pull.reviewDecision, checks: pull.checks,
  additions: pull.additions, deletions: pull.deletions, updatedAt: pull.updatedAt ?? null,
});

async function pullsOfGitHub(ask: Ask, projectId: string, { path }: OverviewRepo, maxAge: number): Promise<Pulls> {
  const { items, totalCount } = fieldsOf(await ask<unknown>('get-pull-requests', projectId, path, { maxAge }));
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

/** The page the GitLab view opens with, which has the newest, and one of those that changed last. `total` counts all of them. */
async function pullsOfGitLab(ask: Ask, projectId: string, { path }: OverviewRepo, maxAge: number): Promise<Pulls> {
  const read = async (opts: object): Promise<{ rows: MergeRequestRow[]; total: unknown; nextPage: unknown }> => {
    const { items, total, nextPage } = fieldsOf(await ask<unknown>('get-gitlab-merge-requests', projectId, path, { state: 'opened', page: 1, maxAge, ...opts }));
    return { rows: listIn(items, 'the merge requests') as MergeRequestRow[], total, nextPage };
  };
  const { rows, total, nextPage } = await read({});
  const changed = typeof nextPage === 'number' ? (await read({ sort: 'updated-desc' })).rows : [];
  const items = [...new Map([...rows, ...changed].map(row => [row.iid, ofGitLab(path, row)])).values()];
  return { items, total: countIn(total, items.length) };
}

const changedAt = ({ updatedAt }: PullItem): number => (updatedAt ? Date.parse(updatedAt) || 0 : 0);

export const pullsReader: SourceReader<PullsSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-pull-request', 'run-pull-request-action', 'edit-gitlab-merge-request'],
  read: ({ id }, tools) => readParts<PullItem>(tools, {
    none: 'No GitHub or GitLab repository in this project',
    order: (a, b) => changedAt(b) - changedAt(a),
    services: {
      github: { read: (repo, ask) => pullsOfGitHub(ask, id, repo, tools.maxAge), signIn: 'Sign in to GitHub to see pull requests' },
      gitlab: { read: (repo, ask) => pullsOfGitLab(ask, id, repo, tools.maxAge), signIn: 'Sign in to GitLab to see merge requests' },
    },
  }),
};
