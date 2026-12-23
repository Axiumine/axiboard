// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project's repositories have on GitHub and GitLab. Each repository is read by itself: one that fails is named
// and the others stay, and the source fails only when none could be read.
import type { PullItem, PullsSource } from '../../../../shared/src/overview/sources';
import type { MergeRequestRow } from '../../../../shared/src/remote/dto-gitlab';
import type { PullRequest } from '../../../../shared/src/remote/dto-review';
import { fieldsOf } from '../../../common/unknown-values';
import { mapLimit } from '../../disk-usage';
import { listIn, SourceError, type Answered, type OverviewRepo, type ReadTools, type SourceReader } from '../reading';

type Service = 'github' | 'gitlab';
type Ask = ReadTools['ask'];

/** A repository on a service: a repository can be on both. */
interface Place { service: Service; repo: OverviewRepo }
interface Pulls { items: PullItem[]; total: number }
type Read = Place & ({ pulls: Pulls } | { error: unknown });
type Failed = Place & { error: unknown };

/** Repositories read at a time: each is a program and its network. */
const AT_ONCE = 4;
/** Pages of 30 merge requests, as the GitLab view lists them; `total` counts those that come after. */
const MAX_PAGES = 10;

const SERVICE_NAMES: Record<Service, string> = { github: 'GitHub', gitlab: 'GitLab' };
const SIGN_IN_TEXTS: Record<Service, string> = {
  github: 'Sign in to GitHub to see pull requests', gitlab: 'Sign in to GitLab to see merge requests',
};
/** There is no login to ask with: the command of the service is missing, or signed out. */
const SIGNED_OUT = new Set(['gh-missing', 'gh-auth', 'glab-missing', 'glab-auth']);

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

async function readPlace(ask: Ask, projectId: string, place: Place): Promise<Read> {
  try {
    const pulls = await (place.service === 'github' ? pullsOfGitHub : pullsOfGitLab)(ask, projectId, place.repo);
    return { ...place, pulls };
  } catch (error) {
    return { ...place, error };
  }
}

const isSignedOut = ({ error }: Failed): boolean => error instanceof SourceError && error.code !== null && SIGNED_OUT.has(error.code);

/** What to say of the ones that failed: the service's name, once, where nobody is signed in; else the repository's. */
const failedNames = (failed: readonly Failed[]): string[] =>
  [...new Set(failed.map(one => (isSignedOut(one) ? SERVICE_NAMES[one.service] : one.repo.name)))];

/** None could be read: a login is missing, or the first real error is the source's. */
function noneOf(failed: readonly Failed[]): Answered<PullsSource> {
  const broken = failed.find(one => !isSignedOut(one));
  if (broken) throw broken.error;
  const service = failed.some(one => one.service === 'github') ? 'github' : 'gitlab';
  return { missing: SIGN_IN_TEXTS[service], act: { label: 'Sign in', action: { op: 'sign-in', service } } };
}

export const pullsReader: SourceReader<PullsSource> = {
  kind: 'network',
  events: [],
  async read({ id }, { ask, repos }) {
    const [github, gitlab] = await Promise.all([repos('github'), repos('gitlab')]);
    const places: Place[] = [...github.map(repo => ({ service: 'github' as const, repo })), ...gitlab.map(repo => ({ service: 'gitlab' as const, repo }))];
    if (!places.length) return { missing: 'No GitHub repository in this project' };
    const reads = await mapLimit(places, AT_ONCE, place => readPlace(ask, id, place));
    const good = reads.flatMap(read => ('pulls' in read ? [read.pulls] : []));
    const failed = reads.filter(read => 'error' in read);
    if (!good.length) return noneOf(failed);
    return { value: { items: good.flatMap(({ items }) => items), total: good.reduce((sum, { total }) => sum + total, 0), failed: failedNames(failed) } };
  },
};
