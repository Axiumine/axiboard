// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The open pull requests and merge requests of the project's repositories, and those on GitLab by themselves: what the
// tabs ask, from the same answers (forge-answers.ts). repo-parts.ts reads the repositories, each by itself.
import { oneLine } from '../../../../shared/src/overview/plain-text';
import type { PullItem, PullsSource } from '../../../../shared/src/overview/sources';
import type { GitLabSource } from '../../../../shared/src/overview/sources-forge';
import type { MergeRequestRow, MergeRequestsAnswer } from '../../../../shared/src/remote/dto-gitlab';
import type { OpenListing, PullRequest } from '../../../../shared/src/remote/dto-review';
import { CHOSEN_REMOTE, listIn, partsOf, type Good, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';
import { readParts, type PartRead, type ServicePlan } from '../repo-parts';

type Ask = ReadTools['ask'];
type Pulls = PartRead<PullItem>;

/** The time in a text of a service, as a number to put things in order. */
export const timeIn = (text: string | null): number => (text ? Date.parse(text) || 0 : 0);

export const countIn = (value: unknown, listed: number): number => (typeof value === 'number' ? Math.max(value, listed) : listed);

const ofGitHub = (repoPath: string, pull: PullRequest): PullItem => ({
  service: 'github',
  repoPath,
  number: pull.number,
  title: oneLine(pull.title),
  author: oneLine(pull.author),
  draft: pull.isDraft,
  review: pull.reviewDecision,
  checks: pull.checks,
  additions: pull.additions,
  deletions: pull.deletions,
  createdAt: pull.createdAt,
  updatedAt: pull.updatedAt ?? null,
});

async function pullsOfGitHub(ask: Ask, projectId: string, { path }: OverviewRepo, maxAge: number): Promise<Pulls> {
  const { items, totalCount } = partsOf(await ask<OpenListing>('get-pull-requests', projectId, path, { maxAge }));
  const listed = listIn(items, 'the pull requests').map((pull) => ofGitHub(path, pull));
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
  service: 'gitlab',
  repoPath,
  number: row.iid,
  title: oneLine(row.title),
  author: oneLine(row.author.username),
  draft: row.draft,
  review: reviewOf(row),
  checks: checksOf(row.pipeline?.status),
  additions: null,
  deletions: null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

/** The page the GitLab view opens with, which has the newest, and one of those that changed last. `total` counts all of them. */
async function pullsOfGitLab(ask: Ask, projectId: string, { path }: OverviewRepo, maxAge: number): Promise<Pulls> {
  const read = async (opts: object): Promise<{ rows: MergeRequestRow[]; total: unknown; nextPage: unknown }> => {
    const { items, total, nextPage } = partsOf(await ask<Good<MergeRequestsAnswer>>('get-gitlab-merge-requests', projectId, path, { state: 'opened', page: 1, maxAge, ...opts }));
    return { rows: listIn(items, 'the merge requests'), total, nextPage };
  };
  const { rows, total, nextPage } = await read({});
  const changed = typeof nextPage === 'number' ? (await read({ sort: 'updated-desc' })).rows : [];
  const items = [...new Map([...rows, ...changed].map((row) => [row.iid, ofGitLab(path, row)])).values()];
  return { items, total: countIn(total, items.length) };
}

const lastChanged = (a: PullItem, b: PullItem): number => timeIn(b.updatedAt) - timeIn(a.updatedAt);

const gitLabPlan = (projectId: string, maxAge: number): ServicePlan<PullItem> => ({ read: (repo, ask) => pullsOfGitLab(ask, projectId, repo, maxAge), signIn: 'Sign in to GitLab to see merge requests' });

export const NO_FORGE = 'No GitHub or GitLab repository in this project';

export const pullsReader: SourceReader<PullsSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-pull-request', 'run-pull-request-action', 'edit-gitlab-merge-request'],
  read: ({ id }, tools) =>
    readParts<PullItem>(tools, {
      none: NO_FORGE,
      order: lastChanged,
      services: {
        github: { read: (repo, ask) => pullsOfGitHub(ask, id, repo, tools.maxAge), signIn: 'Sign in to GitHub to see pull requests' },
        gitlab: gitLabPlan(id, tools.maxAge),
      },
    }),
};

export const gitlabReader: SourceReader<GitLabSource, 'network'> = {
  kind: 'network',
  events: [CHOSEN_REMOTE, 'edit-gitlab-merge-request'],
  read: ({ id }, tools) =>
    readParts<PullItem>(tools, {
      none: 'No GitLab repository in this project',
      order: lastChanged,
      services: { gitlab: gitLabPlan(id, tools.maxAge) },
    }),
};
