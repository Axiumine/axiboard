// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// issue-detail.ts — what an open issue shows, as GitHub's issue page does: the issue itself (state,
// description, labels, assignees, milestone, what the account may do), one page of its timeline (comments and
// events, oldest first), and, for the sidebar and the new issue page, what may be picked: labels, people,
// milestones, and the repository's issue templates.
//
// The comments and most events are shaped by pull-request-detail.ts, the same ones a pull request has; the
// events only an issue has (closing with a reason, milestones, locks, pins, references) are shaped here.

import { bool, dig, isObject, labelOf, nodes, num, personOf, rows, str, text } from './gql-read';
import type { Node } from './gql-read';
import * as prDetail from './pull-request-detail';
import * as pr from './pull-requests';

const TIMELINE_PAGE = 50;
const MAX_QUERY = 200;
const NOT_FOUND = { error: 'GitHub does not know this issue, or your account cannot see it.', code: 'not-found' };
const BAD_NUMBER = { error: 'Not an issue number', code: 'bad-request' };
const BAD_CURSOR = { error: 'Not a page cursor', code: 'bad-request' };

const TIMELINE_TYPES = ['ISSUE_COMMENT', 'RENAMED_TITLE_EVENT', 'CLOSED_EVENT', 'REOPENED_EVENT', 'LABELED_EVENT', 'UNLABELED_EVENT', 'ASSIGNED_EVENT', 'UNASSIGNED_EVENT', 'MILESTONED_EVENT', 'DEMILESTONED_EVENT', 'LOCKED_EVENT', 'UNLOCKED_EVENT', 'PINNED_EVENT', 'UNPINNED_EVENT', 'CROSS_REFERENCED_EVENT'];

const REACTIONS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }';
const MESSAGE = `id url body bodyHTML createdAt lastEditedAt authorAssociation
          author { login avatarUrl }
          viewerCanUpdate viewerCanDelete viewerCanReact viewerDidAuthor
          ${REACTIONS}`;
const ASSIGNEE = '... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Organization { login }';
const SOURCE = '__typename ... on Issue { number title url repository { nameWithOwner } } ... on PullRequest { number title url repository { nameWithOwner } }';

const DETAIL_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String, $full: Boolean!) {
  repository(owner: $owner, name: $repo) {
    viewerPermission
    issue(number: $number) {
      id
      ...Head @include(if: $full)
      timelineItems(first: ${TIMELINE_PAGE}, after: $after, itemTypes: [${TIMELINE_TYPES.join(', ')}]) {
        filteredCount
        pageInfo { hasNextPage endCursor }
        nodes {
          __typename
          ... on IssueComment { ${MESSAGE} viewerCanMinimize isMinimized minimizedReason }
          ... on RenamedTitleEvent { createdAt actor { login } previousTitle currentTitle }
          ... on ClosedEvent { createdAt actor { login } stateReason }
          ... on ReopenedEvent { createdAt actor { login } }
          ... on LabeledEvent { createdAt actor { login } label { name color } }
          ... on UnlabeledEvent { createdAt actor { login } label { name color } }
          ... on AssignedEvent { createdAt actor { login } assignee { ${ASSIGNEE} } }
          ... on UnassignedEvent { createdAt actor { login } assignee { ${ASSIGNEE} } }
          ... on MilestonedEvent { createdAt actor { login } milestoneTitle }
          ... on DemilestonedEvent { createdAt actor { login } milestoneTitle }
          ... on LockedEvent { createdAt actor { login } lockReason }
          ... on UnlockedEvent { createdAt actor { login } }
          ... on PinnedEvent { createdAt actor { login } }
          ... on UnpinnedEvent { createdAt actor { login } }
          ... on CrossReferencedEvent { createdAt actor { login } willCloseTarget source { ${SOURCE} } }
        }
      }
    }
  }
}

fragment Head on Issue {
  number title url state stateReason locked activeLockReason isPinned createdAt closedAt lastEditedAt
  body bodyHTML authorAssociation
  author { login avatarUrl }
  viewerCanUpdate viewerCanClose viewerCanReopen viewerCanReact viewerCanLabel viewerCanDelete viewerDidAuthor
  ${REACTIONS}
  labels(first: 50) { nodes { id name color description } }
  assignees(first: 50) { nodes { id login name avatarUrl } }
  milestone { id number title dueOn state description }
  comments { totalCount }
  participants(first: 12) { totalCount nodes { login avatarUrl } }
}`;

const MILESTONES_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    milestones(first: 100, states: [OPEN], query: $query, orderBy: { field: DUE_DATE, direction: ASC }) { totalCount nodes { id number title dueOn description } }
  }
}`;

const TEMPLATES_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    id hasIssuesEnabled
    issueTemplates { name title about body filename }
  }
}`;

/** The events only an issue has, by GitHub's name for them and the view's. */
const OWN_EVENTS: Record<string, string> = {
  ClosedEvent: 'closed',
  MilestonedEvent: 'milestoned',
  DemilestonedEvent: 'demilestoned',
  LockedEvent: 'locked',
  UnlockedEvent: 'unlocked',
  PinnedEvent: 'pinned',
  UnpinnedEvent: 'unpinned',
  CrossReferencedEvent: 'referenced',
};

const REASONS: Record<string, string> = { COMPLETED: 'completed', NOT_PLANNED: 'not-planned', DUPLICATE: 'duplicate' };

const lockWords = (reason: unknown): string => str(reason).toLowerCase().replace(/_/g, ' ');

function referenced(node: Node): Record<string, unknown> {
  const source = dig(node, 'source');
  return {
    subject: `${str(dig(source, 'repository', 'nameWithOwner'))}#${num(dig(source, 'number'))}`,
    to: str(dig(source, 'title')),
    from: dig(source, '__typename') === 'PullRequest' ? 'pull request' : 'issue',
    message: str(dig(source, 'url')),
    willClose: bool(node.willCloseTarget),
  };
}

/** What each of those events says beyond who did it and when. */
const EXTRAS = new Map<string, (node: Node) => Record<string, unknown>>([
  ['closed', (node) => ({ message: REASONS[str(node.stateReason)] || 'completed' })],
  ['milestoned', (node) => ({ subject: str(node.milestoneTitle) })],
  ['demilestoned', (node) => ({ subject: str(node.milestoneTitle) })],
  ['locked', (node) => ({ message: lockWords(node.lockReason) })],
  ['referenced', referenced],
]);

/** One of the events only an issue has, in the shape of the other events; null for any other. */
function ownEvent(node: Node) {
  const type = OWN_EVENTS[str(node.__typename)];
  if (!type) return null;
  return { kind: 'event' as const, type, actor: str(dig(node, 'actor', 'login')) || 'ghost', createdAt: text(node.createdAt), ...EXTRAS.get(type)?.(node) };
}

/** One item of the timeline in the view's shape, or null for a kind the view does not show. */
export function timelineItem(node: Node) {
  return ownEvent(node) || prDetail.timelineItem(node);
}

function milestoneOf(node: unknown) {
  const title = str(dig(node, 'title'));
  if (!title) return null;
  return { id: str(dig(node, 'id')), number: num(dig(node, 'number')), title, dueOn: text(dig(node, 'dueOn')), state: str(dig(node, 'state')) || 'OPEN' };
}

/** What the account may do with the issue. */
const canOf = (node: Node, canWrite: boolean) => ({
  update: bool(node.viewerCanUpdate),
  close: bool(node.viewerCanClose),
  reopen: bool(node.viewerCanReopen),
  react: bool(node.viewerCanReact),
  label: bool(node.viewerCanLabel),
  delete: bool(node.viewerCanDelete),
  write: canWrite,
});

function headOf(node: Node, canWrite: boolean) {
  // The description is shaped as a comment is: who, when, its text, its reactions.
  const message = prDetail.timelineItem({ __typename: 'IssueComment', ...node });
  return {
    id: str(node.id),
    number: num(node.number),
    title: str(node.title),
    url: str(node.url),
    state: node.state === 'CLOSED' ? 'CLOSED' : 'OPEN',
    stateReason: text(node.stateReason),
    locked: bool(node.locked),
    lockReason: text(node.activeLockReason) && lockWords(node.activeLockReason),
    pinned: bool(node.isPinned),
    createdAt: text(node.createdAt),
    closedAt: text(node.closedAt),
    message,
    commentCount: num(dig(node, 'comments', 'totalCount')),
    labels: nodes(node.labels).map(labelOf),
    assignees: nodes(node.assignees).map(personOf),
    milestone: milestoneOf(node.milestone),
    participants: { totalCount: num(dig(node, 'participants', 'totalCount')), items: nodes(node.participants).map((user) => ({ login: str(user.login), avatar: text(user.avatarUrl) })) },
    can: canOf(node, canWrite),
  };
}

/** Reads one query of the folder's repository: { data } or { failure }. */
async function read(dir: string, remote: string | null | undefined, query: string, variables: Record<string, unknown>): Promise<{ data: Node; failure?: undefined } | { failure: pr.ErrorResult; data?: undefined }> {
  const { target, failure } = await pr.targetFor(dir, remote || null);
  if (failure) return { failure };
  const answer = await pr.graphql<Node>(target, query, { owner: target.owner, repo: target.repo, ...variables });
  if (answer.ok) return { data: answer.data };
  // GitHub words a number it has no issue for its own way: the view says what it says for an issue the account cannot see.
  const missing = /Could not resolve to an Issue/i.test(answer.error);
  return { failure: { ...(missing ? NOT_FOUND : answer), ...pr.targetSummary(target) } };
}

export interface DetailOptions {
  remote?: string | null;
  number?: unknown;
  after?: unknown;
}

function timelineOf(connection: unknown) {
  return {
    items: nodes(connection)
      .map(timelineItem)
      .filter((item) => !!item),
    // filteredCount counts the kinds asked for, totalCount every kind of event.
    totalCount: num(dig(connection, 'filteredCount')),
    hasNextPage: bool(dig(connection, 'pageInfo', 'hasNextPage')),
    endCursor: text(dig(connection, 'pageInfo', 'endCursor')),
  };
}

/** The issue read: itself, with `full`, and its timeline from `after`. */
async function load(dir: string, remote: string | null, number: number, after: string | null) {
  const full = !after;
  const { failure, data } = await read(dir, remote, DETAIL_QUERY, { number, after, full });
  if (failure) return failure;
  const issue = dig(data, 'repository', 'issue');
  if (!isObject(issue)) return NOT_FOUND;
  const canWrite = pr.repositoryInfo({ viewerPermission: str(dig(data, 'repository', 'viewerPermission')) }).canWrite;
  return { ok: true as const, number, timeline: timelineOf(dig(issue, 'timelineItems')), ...(full && { issue: headOf(issue, canWrite) }) };
}

/**
 * An issue: itself (description, sidebar, what the account may do), one page of its timeline, oldest first.
 * With `after` only the next page of the timeline comes.
 */
export async function detail(dir: string, { remote = null, number, after = null }: DetailOptions = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  if (!pr.validCursor(after)) return BAD_CURSOR;
  return load(dir, remote, n, text(after));
}

const validSearch = (value: unknown): boolean => value === undefined || value === null || (typeof value === 'string' && value.length <= MAX_QUERY);

const milestoneItem = (node: Node) => ({ id: str(node.id), number: num(node.number), title: str(node.title), dueOn: text(node.dueOn), description: str(node.description) });

async function milestones(dir: string, remote: string | null, query: unknown) {
  if (!validSearch(query)) return { error: 'Not a search', code: 'bad-request' };
  const { failure, data } = await read(dir, remote, MILESTONES_QUERY, { query: query || null });
  if (failure) return failure;
  const connection = dig(data, 'repository', 'milestones');
  return { ok: true as const, kind: 'milestones', items: nodes(connection).map(milestoneItem), totalCount: num(dig(connection, 'totalCount')) };
}

/** What the sidebar and the filters pick from: labels, people who may be assigned (the Pull Requests' own), milestones. */
export async function candidates(dir: string, { remote = null, kind, query = null }: { remote?: string | null; kind?: unknown; query?: unknown } = {}) {
  if (kind === 'labels' || kind === 'users') return prDetail.candidates(dir, { remote, kind, query });
  if (kind !== 'milestones') return { error: 'Only labels, users and milestones are offered', code: 'bad-request' };
  return milestones(dir, remote, query);
}

const templateOf = (node: Node) => ({ name: str(node.name) || str(node.filename), title: str(node.title), about: str(node.about), body: str(node.body) });

/** The repository's issue templates (a blank issue is always there too), and the id a new issue is made in. */
export async function templates(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { failure, data } = await read(dir, remote, TEMPLATES_QUERY, {});
  if (failure) return failure;
  if (dig(data, 'repository', 'hasIssuesEnabled') === false) return { error: 'Issues are turned off for this repository on GitHub.', code: 'issues-off' };
  return { ok: true as const, repoId: str(dig(data, 'repository', 'id')), templates: rows(dig(data, 'repository', 'issueTemplates')).map(templateOf) };
}
