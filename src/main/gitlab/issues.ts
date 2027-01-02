// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues.ts — what the GitLab Issues view lists: a page of the project's issues for a filter (the state, the author,
// the assignee, the labels, the milestone, confidential or not, the search words, the order), 30 to a page, with
// how many issues there are open and closed for the same filter. What an issue shows and what is changed in it are
// issues-detail.ts and issues-edits.ts.

import { PAGE_SIZE, filterParams, normalizeFilter, queryOf } from '../../../shared/src/gitlab-issue-filter';
import type { GitlabIssueFilter } from '../../../shared/src/gitlab-issue-filter';
import { projectEndpoint, restGet } from './api';
import type { RestOk, RestResult } from './api';
import { badRequest, flag, labelOf, list as listOf, milestoneOf, num, obj, personOf, rec, str, summary, targetFor, text, validNumber } from './issues-common';
import type { Failure, Label, Person } from './issues-common';
import type { ProjectTarget } from './remote';

/** One issue of the list, as the view draws a row. */
export interface IssueRow {
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  createdAt: string | null;
  closedAt: string | null;
  updatedAt: string | null;
  author: string;
  authorAvatar: string | null;
  comments: number;
  upvotes: number;
  mergeRequests: number;
  confidential: boolean;
  locked: boolean;
  dueDate: string | null;
  weight: number | null;
  type: string;
  labels: Label[];
  assignees: Person[];
  milestone: { id: string; number: number; title: string } | null;
}

const NOT_AVAILABLE = 'GitLab shows no issues for this project: they may be turned off for it, or your account cannot see them.';

/** One issue of GitLab's list as the view's row. */
export function rowOf(host: string, value: unknown): IssueRow {
  const issue = obj(value);
  const author = personOf(host, issue.author);
  const milestone = milestoneOf(issue.milestone);
  return {
    number: num(issue.iid),
    title: str(issue.title),
    url: str(issue.web_url),
    state: issue.state === 'closed' ? 'CLOSED' : 'OPEN',
    createdAt: text(issue.created_at),
    closedAt: text(issue.closed_at),
    updatedAt: text(issue.updated_at),
    author: author.login,
    authorAvatar: author.avatar,
    comments: num(issue.user_notes_count),
    upvotes: num(issue.upvotes),
    mergeRequests: num(issue.merge_requests_count),
    confidential: flag(issue.confidential),
    locked: flag(issue.discussion_locked),
    dueDate: text(issue.due_date),
    weight: typeof issue.weight === 'number' ? issue.weight : null,
    type: str(issue.issue_type) || 'issue',
    labels: listOf(issue.labels).map(labelOf),
    assignees: listOf(issue.assignees).map((user) => personOf(host, user)),
    milestone: milestone && { id: milestone.id, number: milestone.number, title: milestone.title },
  };
}

/** The numbers of `issues_statistics`: how many issues are open and closed for the filter, or null when they cannot be read. */
function countsOf(answer: RestResult<unknown> | null): { open: number; closed: number } | null {
  if (!answer || 'error' in answer) return null;
  const counts = rec(rec(rec(answer.json)?.statistics)?.counts);
  return counts ? { open: num(counts.opened), closed: num(counts.closed) } : null;
}

/** Why the list could not be read, with a project that has its issues off or hidden said as such. */
function listFailure(failure: Failure): Failure {
  return failure.code === 'forbidden' || failure.code === 'not-found' ? { ...failure, error: NOT_AVAILABLE } : failure;
}

export interface ListOptions {
  remote?: string | null;
  filter?: unknown;
  page?: unknown;
}

async function read(target: ProjectTarget, filter: GitlabIssueFilter, page: number) {
  const params = [...filterParams(filter), ['with_labels_details', 'true'], ['per_page', String(PAGE_SIZE)], ['page', String(page)]] as [string, string][];
  const issues = restGet(target, projectEndpoint(target, `/issues?${queryOf(params)}`));
  // The counts are read with the first page; the pages after it keep them.
  if (page !== 1) return { answer: await issues, counts: null };
  const counts = restGet(target, projectEndpoint(target, `/issues_statistics?${queryOf(filterParams(filter, { counts: true }))}`));
  const [answer, statistics] = await Promise.all([issues, counts]);
  return { answer, counts: countsOf(statistics) };
}

function askedOf(filter: unknown, page: unknown): { filter: GitlabIssueFilter; page: number } | Failure {
  const wanted = normalizeFilter(filter);
  const n = validNumber(page);
  if (!wanted) return badRequest('Not a filter GitLab can take');
  return n ? { filter: wanted, page: n } : badRequest('Not a page number');
}

function pageOf(target: ProjectTarget, asked: { filter: GitlabIssueFilter; page: number }, answer: RestOk<unknown>, counts: ReturnType<typeof countsOf>) {
  return {
    ok: true as const,
    filter: asked.filter,
    page: asked.page,
    items: listOf(answer.json).map((issue) => rowOf(target.host, issue)),
    nextPage: answer.nextPage,
    totalCount: answer.total,
    openCount: counts?.open ?? null,
    closedCount: counts?.closed ?? null,
  };
}

/** A page of the folder's project's issues for a filter. */
export async function list(dir: string, { remote = null, filter, page = 1 }: ListOptions = {}) {
  const asked = askedOf(filter, page);
  if ('error' in asked) return asked;
  const { target, failure } = await targetFor(dir, remote);
  if (failure) return failure;
  const { answer, counts } = await read(target, asked.filter, asked.page);
  if ('error' in answer) return { ...listFailure(answer), ...summary(target) };
  return { ...pageOf(target, asked, answer, counts), ...summary(target) };
}
