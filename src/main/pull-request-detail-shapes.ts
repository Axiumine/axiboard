// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open pull request's conversation in the view's shape: its messages, events, review threads, reviewers and head.

import type { Actor, CommitNode, HeadNode, MessageNode, ReactionGroup, Reviewer, ReviewerNode, ThreadCommentNode, ThreadNode, TimelineNode } from './pull-request-detail-types';

const text = (value: string | null | undefined): string => value || '';
const orNull = <T>(value: T | null | undefined): T | null => value || null;

function login(actor: Actor | null | undefined): string {
  return actor?.login || 'ghost';
}

/** GitHub's reaction groups that have someone in them, as { content, count, mine }. */
export function reactions(groups: (ReactionGroup | null)[] | null | undefined) {
  return (groups || []).filter((g): g is ReactionGroup & { reactors: { totalCount: number } } => !!g?.reactors && g.reactors.totalCount > 0).map((g) => ({ content: g.content, count: g.reactors.totalCount, mine: !!g.viewerHasReacted }));
}

function messageRights(node: MessageNode) {
  return {
    update: !!node.viewerCanUpdate,
    delete: !!node.viewerCanDelete,
    minimize: !!node.viewerCanMinimize,
    react: !!node.viewerCanReact,
  };
}

function minimizedOf(node: MessageNode): string | null {
  return node.isMinimized ? (node.minimizedReason || 'hidden').toLowerCase() : null;
}

/** A comment, a review or a review comment: who, when, the text both as Markdown and as GitHub's HTML, and what may be done to it. */
function message(node: MessageNode, kind: string) {
  return {
    kind,
    id: node.id,
    url: text(node.url),
    author: login(node.author),
    avatar: orNull(node.author?.avatarUrl),
    association: node.authorAssociation || 'NONE',
    body: text(node.body),
    bodyHtml: text(node.bodyHTML),
    createdAt: orNull(node.createdAt),
    editedAt: orNull(node.lastEditedAt),
    mine: !!node.viewerDidAuthor,
    can: messageRights(node),
    minimized: minimizedOf(node),
    reactions: reactions(node.reactionGroups),
  };
}

const namedUser = (node: ReviewerNode): Reviewer => ({
  kind: node.__typename === 'Bot' ? 'bot' : 'user',
  login: node.login || 'ghost',
  name: node.login || 'ghost',
  avatar: orNull(node.avatarUrl),
});

function someReviewer(node: ReviewerNode): Reviewer {
  if (node.__typename === 'Team') return { kind: 'team', login: text(node.slug), name: text(node.name || node.slug) };
  return namedUser(node);
}

const reviewerOf = (node: ReviewerNode | null | undefined): Reviewer | null => (node ? someReviewer(node) : null);

const EVENT_TYPES: Record<string, string> = {
  HeadRefForcePushedEvent: 'force-pushed',
  BaseRefChangedEvent: 'base-changed',
  RenamedTitleEvent: 'renamed',
  ClosedEvent: 'closed',
  ReopenedEvent: 'reopened',
  MergedEvent: 'merged',
  ReadyForReviewEvent: 'ready',
  ConvertToDraftEvent: 'draft',
  ReviewRequestedEvent: 'review-requested',
  ReviewRequestRemovedEvent: 'review-request-removed',
  ReviewDismissedEvent: 'review-dismissed',
  LabeledEvent: 'labeled',
  UnlabeledEvent: 'unlabeled',
  AssignedEvent: 'assigned',
  UnassignedEvent: 'unassigned',
  HeadRefDeletedEvent: 'branch-deleted',
  HeadRefRestoredEvent: 'branch-restored',
};

/** An event of the timeline; the fields beyond the first three depend on its type. */
interface TimelineEvent {
  kind: 'event';
  type: string;
  actor: string;
  createdAt: string | null;
  from?: string;
  to?: string;
  commit?: string;
  subject?: string;
  message?: string;
  label?: { name: string; color: string };
}

const reviewItem = (node: TimelineNode) => ({
  ...message(node, 'review'),
  state: node.state || 'COMMENTED',
  submittedAt: orNull(node.submittedAt || node.createdAt),
});

const commitAuthor = (c: CommitNode): string => c.author?.user?.login || c.author?.name || 'unknown';

function commitItem(node: TimelineNode) {
  const c: CommitNode = node.commit || {};
  return {
    kind: 'commit',
    oid: text(c.oid),
    short: c.abbreviatedOid || text(c.oid).slice(0, 7),
    headline: text(c.messageHeadline),
    author: commitAuthor(c),
    createdAt: orNull(c.committedDate),
    checks: orNull(c.statusCheckRollup?.state),
    url: text(node.url),
  };
}

type Fields = (node: TimelineNode) => Partial<TimelineEvent>;

const asked: Fields = (node) => ({ subject: reviewerOf(node.requestedReviewer)?.name ?? 'someone' });
const labelled: Fields = (node) => ({ label: { name: text(node.label?.name), color: text(node.label?.color) } });
const assigned: Fields = (node) => ({ subject: login(node.assignee) });

/** What each type of event says beyond who and when. */
const EVENT_FIELDS: Partial<Record<string, Fields>> = {
  'force-pushed': (node) => ({ from: text(node.beforeCommit?.abbreviatedOid), to: text(node.afterCommit?.abbreviatedOid) }),
  'base-changed': (node) => ({ from: text(node.previousRefName), to: text(node.currentRefName) }),
  renamed: (node) => ({ from: text(node.previousTitle), to: text(node.currentTitle) }),
  merged: (node) => ({ commit: text(node.mergeCommit?.abbreviatedOid), to: text(node.mergeRefName) }),
  'review-requested': asked,
  'review-request-removed': asked,
  'review-dismissed': (node) => ({ subject: login(node.review?.author), message: text(node.dismissalMessage) }),
  labeled: labelled,
  unlabeled: labelled,
  assigned,
  unassigned: assigned,
  'branch-deleted': (node) => ({ to: text(node.headRefName) }),
};

function eventItem(node: TimelineNode, typename: string): TimelineEvent | null {
  const type = EVENT_TYPES[typename];
  if (!type) return null;
  const event: TimelineEvent = { kind: 'event', type, actor: login(node.actor), createdAt: orNull(node.createdAt) };
  return Object.assign(event, EVENT_FIELDS[type]?.(node));
}

/** One item of the timeline in the view's shape, or null for a kind the view does not show. */
export function timelineItem(node: TimelineNode | null | undefined) {
  if (!node?.__typename) return null;
  if (node.__typename === 'IssueComment') return message(node, 'comment');
  if (node.__typename === 'PullRequestReview') return reviewItem(node);
  if (node.__typename === 'PullRequestCommit') return commitItem(node);
  return eventItem(node, node.__typename);
}

const lineOf = (node: ThreadNode): number | null => node.line ?? node.originalLine ?? null;

const threadRights = (node: ThreadNode) => ({
  resolve: !!node.viewerCanResolve,
  unresolve: !!node.viewerCanUnresolve,
  reply: !!node.viewerCanReply,
});

function threadComments(node: ThreadNode): ThreadCommentNode[] {
  return (node.comments?.nodes || []).filter((c): c is ThreadCommentNode => !!c);
}

export function thread(node: ThreadNode) {
  const comments = threadComments(node);
  const first: ThreadCommentNode = comments[0] || {};
  return {
    id: node.id,
    path: text(node.path),
    line: lineOf(node),
    resolved: !!node.isResolved,
    outdated: !!node.isOutdated,
    resolvedBy: node.resolvedBy ? login(node.resolvedBy) : null,
    can: threadRights(node),
    reviewId: orNull(first.pullRequestReview?.id),
    diffHunk: text(first.diffHunk),
    comments: comments.map((c) => ({ ...message(c, 'review-comment'), replyTo: orNull(c.replyTo?.id) })),
  };
}

function addReviews(byKey: Map<string, Reviewer>, head: HeadNode): void {
  for (const review of head.latestReviews?.nodes || []) {
    if (!review?.author) continue;
    const who = someReviewer({ __typename: 'User', ...review.author });
    byKey.set(`user:${who.login}`, { ...who, state: review.state || 'COMMENTED' });
  }
}

function addRequests(byKey: Map<string, Reviewer>, head: HeadNode): void {
  for (const request of head.reviewRequests?.nodes || []) {
    const who = reviewerOf(request?.requestedReviewer);
    if (!who) continue;
    const key = `${who.kind === 'team' ? 'team' : 'user'}:${who.login}`;
    byKey.set(key, { ...(byKey.get(key) || who), ...who, state: 'REQUESTED' });
  }
}

/**
 * The people on the sidebar's Reviewers: those who reviewed, with their latest
 * review's state, and those asked to, as REQUESTED (asking again after a
 * review counts as asked).
 */
export function reviewers(head: HeadNode): Reviewer[] {
  const byKey = new Map<string, Reviewer>();
  addReviews(byKey, head);
  addRequests(byKey, head);
  return [...byKey.values()];
}

const headRights = (node: HeadNode) => ({
  update: !!node.viewerCanUpdate,
  react: !!node.viewerCanReact,
  close: !!node.viewerCanClose,
  reopen: !!node.viewerCanReopen,
  updateBranch: !!node.viewerCanUpdateBranch,
  label: !!node.viewerCanLabel,
  assign: !!node.viewerCanAssign,
});

function headDescription(node: HeadNode) {
  return {
    id: node.id,
    number: node.number,
    title: text(node.title),
    url: text(node.url),
    state: node.state,
    isDraft: !!node.isDraft,
    body: text(node.body),
    bodyHtml: text(node.bodyHTML),
    author: login(node.author),
    avatar: orNull(node.author?.avatarUrl),
    association: node.authorAssociation || 'NONE',
    createdAt: orNull(node.createdAt),
    editedAt: orNull(node.lastEditedAt),
    mine: !!node.viewerDidAuthor,
    can: headRights(node),
  };
}

const headChecks = (node: HeadNode): string | null => orNull(node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state);

function headMerge(node: HeadNode) {
  return {
    mergeStateStatus: node.mergeStateStatus || 'UNKNOWN', // BEHIND | BLOCKED | CLEAN | DIRTY | DRAFT | HAS_HOOKS | UNSTABLE | UNKNOWN
    mergeable: node.mergeable || 'UNKNOWN',
    comments: node.totalCommentsCount || 0,
    commitCount: node.allCommits?.totalCount || 0,
    reviewDecision: orNull(node.reviewDecision),
    head: text(node.headRefName),
    headOid: text(node.headRefOid),
    base: text(node.baseRefName),
    crossRepository: !!node.isCrossRepository,
    checks: headChecks(node),
  };
}

function assigneesOf(node: HeadNode) {
  return (node.assignees?.nodes || []).filter((a) => !!a).map((a) => ({ id: a.id, login: a.login, avatar: orNull(a.avatarUrl) }));
}

function labelsOf(node: HeadNode) {
  return (node.labels?.nodes || []).filter((l) => !!l).map((l) => ({ id: l.id, name: l.name, color: text(l.color), description: text(l.description) }));
}

export function pullRequestHead(node: HeadNode) {
  return {
    ...headDescription(node),
    ...headMerge(node),
    reactions: reactions(node.reactionGroups),
    reviewers: reviewers(node),
    assignees: assigneesOf(node),
    labels: labelsOf(node),
    pendingReviewId: orNull(node.pendingReviews?.nodes?.[0]?.id),
  };
}
