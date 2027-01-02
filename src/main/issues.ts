// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issues.ts — what the Issues view lists: a page of the repository's issues for a GitHub search query
// (`is:open label:bug`, as GitHub's own box takes it), newest first unless the query says otherwise, with how
// many issues there are open and closed for the same query. What an issue shows and what is changed in it
// are issue-detail.ts and issue-edits.ts.
//
// Like pull-request-search.ts it goes through pull-requests.ts (its runner and its repository), so the gh it
// runs, the remote it picks and the errors it gives are the Pull Requests view's, and a test's fake gh
// answers here too.

import { DEFAULT_QUERY, scopedQuery, validQuery, withState } from '../../shared/src/issue-query';
import { bool, colorOf, dig, nodes, num, str, text } from './gql-read';
import type { Node } from './gql-read';
import * as pr from './pull-requests';

export const PAGE_SIZE = 30;

const LIST_QUERY = `query($owner: String!, $repo: String!, $q: String!, $openQ: String!, $closedQ: String!, $first: Int!, $after: String) {
  repository(owner: $owner, name: $repo) { id nameWithOwner hasIssuesEnabled }
  list: search(query: $q, type: ISSUE, first: $first, after: $after) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on Issue {
        id number title url state stateReason createdAt closedAt updatedAt isPinned
        author { login avatarUrl }
        comments { totalCount }
        labels(first: 10) { nodes { id name color } }
        assignees(first: 5) { nodes { login avatarUrl } }
        milestone { number title }
      }
    }
  }
  open: search(query: $openQ, type: ISSUE, first: 1) { issueCount }
  closed: search(query: $closedQ, type: ISSUE, first: 1) { issueCount }
}`;

/** One issue of the list, as the view draws a row. */
export interface IssueRow {
  id: string;
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  stateReason: string | null;
  createdAt: string | null;
  closedAt: string | null;
  updatedAt: string | null;
  pinned: boolean;
  author: string;
  authorAvatar: string | null;
  comments: number;
  labels: { id: string; name: string; color: string }[];
  assignees: { login: string; avatar: string | null }[];
  milestone: { number: number; title: string } | null;
}

function milestoneOf(node: unknown): IssueRow['milestone'] {
  const title = str(dig(node, 'title'));
  return title ? { number: num(dig(node, 'number')), title } : null;
}

function rowOf(node: Node): IssueRow {
  return {
    id: str(node.id),
    number: num(node.number),
    title: str(node.title),
    url: str(node.url),
    state: node.state === 'CLOSED' ? 'CLOSED' : 'OPEN',
    stateReason: text(node.stateReason),
    createdAt: text(node.createdAt),
    closedAt: text(node.closedAt),
    updatedAt: text(node.updatedAt),
    pinned: bool(node.isPinned),
    author: str(dig(node, 'author', 'login')) || 'ghost',
    authorAvatar: text(dig(node, 'author', 'avatarUrl')),
    comments: num(dig(node, 'comments', 'totalCount')),
    labels: nodes(node.labels).map((label) => ({ id: str(label.id), name: str(label.name), color: colorOf(label.color) })),
    assignees: nodes(node.assignees).map((user) => ({ login: str(user.login), avatar: text(user.avatarUrl) })),
    milestone: milestoneOf(node.milestone),
  };
}

export interface ListOptions {
  remote?: string | null;
  query?: unknown;
  after?: unknown;
}

function badRequest(error: string): pr.ErrorResult {
  return { error, code: 'bad-request' };
}

function pageOf(data: Node, query: string) {
  return {
    ok: true as const,
    query,
    repoId: str(dig(data, 'repository', 'id')),
    nameWithOwner: str(dig(data, 'repository', 'nameWithOwner')),
    items: nodes(data.list).map(rowOf),
    totalCount: num(dig(data, 'list', 'issueCount')),
    openCount: num(dig(data, 'open', 'issueCount')),
    closedCount: num(dig(data, 'closed', 'issueCount')),
    hasNextPage: bool(dig(data, 'list', 'pageInfo', 'hasNextPage')),
    endCursor: text(dig(data, 'list', 'pageInfo', 'endCursor')),
  };
}

/** What is wrong with a request for a page, in words, or null. */
function refused(query: unknown, after: unknown): pr.ErrorResult | null {
  if (!validQuery(query)) return badRequest('Not a search GitHub can take');
  return pr.validCursor(after) ? null : badRequest('Not a page cursor');
}

/** A page of the folder's repository's issues for a query. */
export async function list(dir: string, { remote = null, query = DEFAULT_QUERY, after = null }: ListOptions = {}) {
  const bad = refused(query, after);
  if (bad) return bad;
  const asked = String(query);
  const { target, failure } = await pr.targetFor(dir, remote);
  if (failure) return failure;
  const repo = `${target.owner}/${target.repo}`;
  const answer = await pr.graphql<Node>(target, LIST_QUERY, {
    owner: target.owner,
    repo: target.repo,
    first: PAGE_SIZE,
    after: after || null,
    q: scopedQuery(asked, repo),
    openQ: scopedQuery(withState(asked, 'open'), repo),
    closedQ: scopedQuery(withState(asked, 'closed'), repo),
  });
  if (!answer.ok) return { ...answer, ...pr.targetSummary(target) };
  if (dig(answer.data, 'repository', 'hasIssuesEnabled') === false) {
    return { error: 'Issues are turned off for this repository on GitHub.', code: 'issues-off', ...pr.targetSummary(target) };
  }
  return { ...pageOf(answer.data, asked), ...pr.targetSummary(target) };
}
