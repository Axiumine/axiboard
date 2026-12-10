// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pull-request-detail.js — what an open pull request shows in the Pull Requests
// view, as GitHub's own page does: its conversation (the description, the
// comments, the reviews and their threads, the events), its commits and their
// files, its checks and the log of a job, the files marked as viewed, and what
// the editors need (the branches for Change base, labels and people for the
// sidebar, a Markdown preview).
//
// Everything goes through pull-requests.js: the same gh, the same choice of
// remote, the same error words. Reads are GraphQL, the query and its variables
// as JSON on stdin; the REST calls (a commit's files, a job's log, the preview)
// put only validated numbers and hashes in their path, and the preview's text
// goes on stdin.

import * as pr from './pull-requests';

const TIMELINE_PAGE = 100;
const MAX_COMMIT_PAGES = 3; // GitHub lists at most 250 commits of a pull request
const MAX_CHECK_PAGES = 5;
const MAX_VIEWED_PAGES = 30; // 3000 files, as many as GitHub lists
const MAX_LOG_BYTES = 2 * 1024 * 1024;
const MAX_MARKDOWN = 65536; // GitHub's own limit for a body
const MAX_QUERY = 200;

const TIMELINE_TYPES = [
  'ISSUE_COMMENT', 'PULL_REQUEST_REVIEW', 'PULL_REQUEST_COMMIT',
  'HEAD_REF_FORCE_PUSHED_EVENT', 'BASE_REF_CHANGED_EVENT', 'RENAMED_TITLE_EVENT',
  'CLOSED_EVENT', 'REOPENED_EVENT', 'MERGED_EVENT', 'READY_FOR_REVIEW_EVENT', 'CONVERT_TO_DRAFT_EVENT',
  'REVIEW_REQUESTED_EVENT', 'REVIEW_REQUEST_REMOVED_EVENT', 'REVIEW_DISMISSED_EVENT',
  'LABELED_EVENT', 'UNLABELED_EVENT', 'ASSIGNED_EVENT', 'UNASSIGNED_EVENT',
  'HEAD_REF_DELETED_EVENT', 'HEAD_REF_RESTORED_EVENT',
];

// --- Queries ---

const REACTIONS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }';
const MESSAGE = `id url body bodyHTML createdAt lastEditedAt authorAssociation
          author { login avatarUrl }
          viewerCanUpdate viewerCanDelete viewerCanReact viewerDidAuthor
          ${REACTIONS}`;
const REVIEWER = '__typename ... on User { login avatarUrl } ... on Team { name slug } ... on Bot { login } ... on Mannequin { login }';
const ASSIGNEE = '... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Organization { login }';

const CONVERSATION_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String, $full: Boolean!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      id
      ...Head @include(if: $full)
      timelineItems(first: ${TIMELINE_PAGE}, after: $after, itemTypes: [${TIMELINE_TYPES.join(', ')}]) {
        filteredCount
        pageInfo { hasNextPage endCursor }
        nodes {
          __typename
          ... on IssueComment { ${MESSAGE} viewerCanMinimize isMinimized minimizedReason }
          ... on PullRequestReview { ${MESSAGE} state submittedAt }
          ... on PullRequestCommit { url commit { oid abbreviatedOid messageHeadline committedDate author { name user { login } } statusCheckRollup { state } } }
          ... on HeadRefForcePushedEvent { createdAt actor { login } beforeCommit { abbreviatedOid } afterCommit { abbreviatedOid } }
          ... on BaseRefChangedEvent { createdAt actor { login } previousRefName currentRefName }
          ... on RenamedTitleEvent { createdAt actor { login } previousTitle currentTitle }
          ... on ClosedEvent { createdAt actor { login } }
          ... on ReopenedEvent { createdAt actor { login } }
          ... on MergedEvent { createdAt actor { login } mergeRefName mergeCommit: commit { abbreviatedOid } }
          ... on ReadyForReviewEvent { createdAt actor { login } }
          ... on ConvertToDraftEvent { createdAt actor { login } }
          ... on ReviewRequestedEvent { createdAt actor { login } requestedReviewer { ${REVIEWER} } }
          ... on ReviewRequestRemovedEvent { createdAt actor { login } requestedReviewer { ${REVIEWER} } }
          ... on ReviewDismissedEvent { createdAt actor { login } dismissalMessage review { author { login } } }
          ... on LabeledEvent { createdAt actor { login } label { name color } }
          ... on UnlabeledEvent { createdAt actor { login } label { name color } }
          ... on AssignedEvent { createdAt actor { login } assignee { ${ASSIGNEE} } }
          ... on UnassignedEvent { createdAt actor { login } assignee { ${ASSIGNEE} } }
          ... on HeadRefDeletedEvent { createdAt actor { login } headRefName }
          ... on HeadRefRestoredEvent { createdAt actor { login } }
        }
      }
      reviewThreads(first: 100) @include(if: $full) {
        nodes {
          id isResolved isOutdated path line originalLine
          resolvedBy { login }
          viewerCanResolve viewerCanUnresolve viewerCanReply
          comments(first: 100) {
            nodes {
              ${MESSAGE} viewerCanMinimize isMinimized minimizedReason
              diffHunk outdated replyTo { id } pullRequestReview { id }
            }
          }
        }
      }
    }
  }
}

fragment Head on PullRequest {
  number title url state isDraft body bodyHTML createdAt lastEditedAt authorAssociation
  author { login avatarUrl }
  viewerCanUpdate viewerCanReact viewerCanClose viewerCanReopen viewerCanUpdateBranch viewerCanLabel viewerCanAssign viewerDidAuthor
  mergeStateStatus mergeable reviewDecision headRefName headRefOid baseRefName isCrossRepository
  totalCommentsCount allCommits: commits { totalCount }
  ${REACTIONS}
  reviewRequests(first: 50) { nodes { requestedReviewer { ${REVIEWER} } } }
  latestReviews(first: 50) { nodes { state submittedAt author { login avatarUrl } } }
  assignees(first: 50) { nodes { id login avatarUrl } }
  labels(first: 50) { nodes { id name color description } }
  pendingReviews: reviews(states: [PENDING], first: 1) { nodes { id } }
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
}`;

const COMMITS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      commits(first: 100, after: $after) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          commit {
            oid abbreviatedOid messageHeadline messageBody committedDate url
            author { name user { login avatarUrl } }
            statusCheckRollup { state }
          }
        }
      }
    }
  }
}`;

const CHECKS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      headRefOid
      commits(last: 1) {
        nodes {
          commit {
            oid
            statusCheckRollup {
              state
              contexts(first: 100, after: $after) {
                totalCount
                pageInfo { hasNextPage endCursor }
                nodes {
                  __typename
                  ... on CheckRun {
                    databaseId name status conclusion startedAt completedAt detailsUrl title
                    isRequired(pullRequestNumber: $number)
                    checkSuite { app { name } workflowRun { databaseId event url workflow { name } } }
                  }
                  ... on StatusContext {
                    context state description targetUrl createdAt
                    isRequired(pullRequestNumber: $number)
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;

const VIEWED_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      files(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { path viewerViewedState }
      }
    }
  }
}`;

const BRANCHES_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, query: $query, orderBy: { field: ALPHABETICAL, direction: ASC }) {
      totalCount
      nodes { name }
    }
  }
}`;

const LABELS_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    labels(first: 100, query: $query, orderBy: { field: NAME, direction: ASC }) {
      totalCount
      nodes { id name color description }
    }
  }
}`;

const USERS_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    assignableUsers(first: 100, query: $query) {
      totalCount
      nodes { id login name avatarUrl }
    }
  }
}`;

// --- Types ---

/** A failure in the view's words: what pull-requests gives for an error. */
interface Failure { error: string; code: string }

interface Target { host: string; owner: string; repo: string }

interface Actor { login?: string | null; avatarUrl?: string | null }

interface ReactionGroup {
  content: string;
  viewerHasReacted?: boolean | null;
  reactors?: { totalCount: number } | null;
}

interface Connection<T> {
  totalCount?: number | null;
  filteredCount?: number | null;
  pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null } | null;
  nodes?: (T | null)[] | null;
}

interface MessageNode {
  id?: string;
  url?: string | null;
  body?: string | null;
  bodyHTML?: string | null;
  createdAt?: string | null;
  lastEditedAt?: string | null;
  authorAssociation?: string | null;
  author?: Actor | null;
  viewerCanUpdate?: boolean | null;
  viewerCanDelete?: boolean | null;
  viewerCanReact?: boolean | null;
  viewerCanMinimize?: boolean | null;
  viewerDidAuthor?: boolean | null;
  isMinimized?: boolean | null;
  minimizedReason?: string | null;
  reactionGroups?: (ReactionGroup | null)[] | null;
}

interface ReviewerNode {
  __typename?: string;
  login?: string | null;
  avatarUrl?: string | null;
  name?: string | null;
  slug?: string | null;
}

interface CommitNode {
  oid?: string;
  abbreviatedOid?: string | null;
  messageHeadline?: string | null;
  messageBody?: string | null;
  committedDate?: string | null;
  url?: string | null;
  author?: { name?: string | null; user?: { login?: string | null; avatarUrl?: string | null } | null } | null;
  statusCheckRollup?: { state?: string | null; contexts?: Connection<CheckNode> | null } | null;
}

interface TimelineNode extends MessageNode {
  __typename?: string;
  state?: string | null;
  submittedAt?: string | null;
  commit?: CommitNode | null;
  actor?: Actor | null;
  beforeCommit?: { abbreviatedOid?: string | null } | null;
  afterCommit?: { abbreviatedOid?: string | null } | null;
  previousRefName?: string | null;
  currentRefName?: string | null;
  previousTitle?: string | null;
  currentTitle?: string | null;
  mergeCommit?: { abbreviatedOid?: string | null } | null;
  mergeRefName?: string | null;
  requestedReviewer?: ReviewerNode | null;
  dismissalMessage?: string | null;
  review?: { author?: Actor | null } | null;
  label?: { name?: string | null; color?: string | null } | null;
  assignee?: Actor | null;
  headRefName?: string | null;
}

interface ThreadCommentNode extends MessageNode {
  diffHunk?: string | null;
  replyTo?: { id?: string | null } | null;
  pullRequestReview?: { id?: string | null } | null;
}

interface ThreadNode {
  id?: string;
  path?: string | null;
  line?: number | null;
  originalLine?: number | null;
  isResolved?: boolean | null;
  isOutdated?: boolean | null;
  resolvedBy?: Actor | null;
  viewerCanResolve?: boolean | null;
  viewerCanUnresolve?: boolean | null;
  viewerCanReply?: boolean | null;
  comments?: Connection<ThreadCommentNode> | null;
}

interface Review {
  state?: string | null;
  author?: Actor | null;
}

interface Reviewer {
  kind: string;
  login: string;
  name: string;
  avatar?: string | null;
  state?: string;
}

interface HeadNode extends MessageNode {
  number?: number;
  title?: string | null;
  state?: string;
  isDraft?: boolean | null;
  viewerCanClose?: boolean | null;
  viewerCanReopen?: boolean | null;
  viewerCanUpdateBranch?: boolean | null;
  viewerCanLabel?: boolean | null;
  viewerCanAssign?: boolean | null;
  mergeStateStatus?: string | null;
  mergeable?: string | null;
  reviewDecision?: string | null;
  headRefName?: string | null;
  headRefOid?: string | null;
  baseRefName?: string | null;
  isCrossRepository?: boolean | null;
  totalCommentsCount?: number | null;
  allCommits?: { totalCount?: number | null } | null;
  reviewRequests?: Connection<{ requestedReviewer?: ReviewerNode | null }> | null;
  latestReviews?: Connection<Review> | null;
  assignees?: Connection<{ id?: string; login?: string; avatarUrl?: string | null }> | null;
  labels?: Connection<{ id?: string; name?: string; color?: string | null; description?: string | null }> | null;
  pendingReviews?: Connection<{ id?: string }> | null;
  commits?: Connection<{ commit?: CommitNode | null }> | null;
}

interface CheckNode {
  __typename?: string;
  databaseId?: number | null;
  name?: string | null;
  status?: string | null;
  conclusion?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  detailsUrl?: string | null;
  title?: string | null;
  isRequired?: boolean | null;
  checkSuite?: {
    app?: { name?: string | null } | null;
    workflowRun?: { databaseId?: number | null; event?: string | null; url?: string | null; workflow?: { name?: string | null } | null } | null;
  } | null;
  context?: string | null;
  state?: string | null;
  description?: string | null;
  targetUrl?: string | null;
  createdAt?: string | null;
}

interface Check {
  kind: string;
  id: number | null;
  name: string;
  title: string;
  group: string;
  app: string;
  runId: number | null;
  event: string;
  status: string;
  conclusion: string | null;
  bucket: string;
  startedAt: string | null;
  completedAt: string | null;
  url: string;
  required: boolean;
  actions: boolean;
}

interface PullRequestData {
  id?: string;
  headRefOid?: string | null;
  timelineItems?: Connection<TimelineNode> | null;
  reviewThreads?: Connection<ThreadNode> | null;
  commits?: Connection<{ commit?: CommitNode | null }> | null;
  files?: Connection<{ path?: string; viewerViewedState?: string }> | null;
}

interface RepositoryData {
  pullRequest?: (PullRequestData & HeadNode) | null;
  defaultBranchRef?: { name?: string | null } | null;
  refs?: Connection<{ name?: string }> | null;
  labels?: Connection<{ id?: string; name?: string; color?: string | null; description?: string | null }> | null;
  assignableUsers?: Connection<{ id?: string; login?: string; name?: string | null; avatarUrl?: string | null }> | null;
}

interface GraphqlData { repository: RepositoryData }

interface GhResult { code: number | null; stdout: string; stderr?: string }

// --- Shapes ---

function login(actor: Actor | null | undefined): string {
  return (actor && actor.login) || 'ghost';
}

/** GitHub's reaction groups that have someone in them, as { content, count, mine }. */
function reactions(groups: (ReactionGroup | null)[] | null | undefined) {
  return (groups || [])
    .filter((g): g is ReactionGroup & { reactors: { totalCount: number } } => !!(g && g.reactors && g.reactors.totalCount > 0))
    .map(g => ({ content: g.content, count: g.reactors.totalCount, mine: !!g.viewerHasReacted }));
}

/** A comment, a review or a review comment: who, when, the text both as Markdown and as GitHub's HTML, and what may be done to it. */
function message(node: MessageNode, kind: string) {
  return {
    kind,
    id: node.id,
    url: node.url || '',
    author: login(node.author),
    avatar: (node.author && node.author.avatarUrl) || null,
    association: node.authorAssociation || 'NONE',
    body: node.body || '',
    bodyHtml: node.bodyHTML || '',
    createdAt: node.createdAt || null,
    editedAt: node.lastEditedAt || null,
    mine: !!node.viewerDidAuthor,
    can: {
      update: !!node.viewerCanUpdate,
      delete: !!node.viewerCanDelete,
      minimize: !!node.viewerCanMinimize,
      react: !!node.viewerCanReact,
    },
    minimized: node.isMinimized ? String(node.minimizedReason || 'hidden').toLowerCase() : null,
    reactions: reactions(node.reactionGroups),
  };
}

function reviewerOf(node: ReviewerNode | null | undefined): Reviewer | null {
  if (!node) return null;
  if (node.__typename === 'Team') return { kind: 'team', login: node.slug || '', name: node.name || node.slug || '' };
  return { kind: node.__typename === 'Bot' ? 'bot' : 'user', login: node.login || 'ghost', name: node.login || 'ghost', avatar: node.avatarUrl || null };
}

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

/** One item of the timeline in the view's shape, or null for a kind the view does not show. */
function timelineItem(node: TimelineNode | null | undefined) {
  if (!node || !node.__typename) return null;
  if (node.__typename === 'IssueComment') return message(node, 'comment');
  if (node.__typename === 'PullRequestReview') {
    return { ...message(node, 'review'), state: node.state || 'COMMENTED', submittedAt: node.submittedAt || node.createdAt || null };
  }
  if (node.__typename === 'PullRequestCommit') {
    const c: CommitNode = node.commit || {};
    return {
      kind: 'commit',
      oid: c.oid || '',
      short: c.abbreviatedOid || String(c.oid || '').slice(0, 7),
      headline: c.messageHeadline || '',
      author: (c.author && ((c.author.user && c.author.user.login) || c.author.name)) || 'unknown',
      createdAt: c.committedDate || null,
      checks: (c.statusCheckRollup && c.statusCheckRollup.state) || null,
      url: node.url || '',
    };
  }
  const type = EVENT_TYPES[node.__typename];
  if (!type) return null;
  const event: TimelineEvent = { kind: 'event', type, actor: login(node.actor), createdAt: node.createdAt || null };
  if (type === 'force-pushed') {
    event.from = (node.beforeCommit && node.beforeCommit.abbreviatedOid) || '';
    event.to = (node.afterCommit && node.afterCommit.abbreviatedOid) || '';
  } else if (type === 'base-changed') {
    event.from = node.previousRefName || '';
    event.to = node.currentRefName || '';
  } else if (type === 'renamed') {
    event.from = node.previousTitle || '';
    event.to = node.currentTitle || '';
  } else if (type === 'merged') {
    event.commit = (node.mergeCommit && node.mergeCommit.abbreviatedOid) || '';
    event.to = node.mergeRefName || '';
  } else if (type === 'review-requested' || type === 'review-request-removed') {
    const reviewer = reviewerOf(node.requestedReviewer);
    event.subject = reviewer ? reviewer.name : 'someone';
  } else if (type === 'review-dismissed') {
    event.subject = login(node.review && node.review.author);
    event.message = node.dismissalMessage || '';
  } else if (type === 'labeled' || type === 'unlabeled') {
    event.label = { name: (node.label && node.label.name) || '', color: (node.label && node.label.color) || '' };
  } else if (type === 'assigned' || type === 'unassigned') {
    event.subject = login(node.assignee);
  } else if (type === 'branch-deleted') {
    event.to = node.headRefName || '';
  }
  return event;
}

function thread(node: ThreadNode) {
  const comments = ((node.comments && node.comments.nodes) || []).filter((c): c is ThreadCommentNode => !!c);
  const first: ThreadCommentNode = comments[0] || {};
  return {
    id: node.id,
    path: node.path || '',
    line: node.line != null ? node.line : (node.originalLine != null ? node.originalLine : null),
    resolved: !!node.isResolved,
    outdated: !!node.isOutdated,
    resolvedBy: node.resolvedBy ? login(node.resolvedBy) : null,
    can: { resolve: !!node.viewerCanResolve, unresolve: !!node.viewerCanUnresolve, reply: !!node.viewerCanReply },
    reviewId: (first.pullRequestReview && first.pullRequestReview.id) || null,
    diffHunk: first.diffHunk || '',
    comments: comments.map(c => ({ ...message(c, 'review-comment'), replyTo: (c.replyTo && c.replyTo.id) || null })),
  };
}

/**
 * The people on the sidebar's Reviewers: those who reviewed, with their latest
 * review's state, and those asked to, as REQUESTED (asking again after a
 * review counts as asked).
 */
function reviewers(head: HeadNode): Reviewer[] {
  const byKey = new Map<string, Reviewer>();
  for (const review of (head.latestReviews && head.latestReviews.nodes) || []) {
    if (!review || !review.author) continue;
    const who = reviewerOf({ __typename: 'User', ...review.author }) as Reviewer;
    byKey.set(`user:${who.login}`, { ...who, state: review.state || 'COMMENTED' });
  }
  for (const request of (head.reviewRequests && head.reviewRequests.nodes) || []) {
    const who = reviewerOf(request && request.requestedReviewer);
    if (!who) continue;
    const key = `${who.kind === 'team' ? 'team' : 'user'}:${who.login}`;
    byKey.set(key, { ...(byKey.get(key) || who), ...who, state: 'REQUESTED' });
  }
  return [...byKey.values()];
}

function pullRequestHead(node: HeadNode) {
  const commit = node.commits && node.commits.nodes && node.commits.nodes[0] && node.commits.nodes[0].commit;
  const pending = node.pendingReviews && node.pendingReviews.nodes && node.pendingReviews.nodes[0];
  return {
    id: node.id,
    number: node.number,
    title: node.title || '',
    url: node.url || '',
    state: node.state,
    isDraft: !!node.isDraft,
    body: node.body || '',
    bodyHtml: node.bodyHTML || '',
    author: login(node.author),
    avatar: (node.author && node.author.avatarUrl) || null,
    association: node.authorAssociation || 'NONE',
    createdAt: node.createdAt || null,
    editedAt: node.lastEditedAt || null,
    mine: !!node.viewerDidAuthor,
    can: {
      update: !!node.viewerCanUpdate,
      react: !!node.viewerCanReact,
      close: !!node.viewerCanClose,
      reopen: !!node.viewerCanReopen,
      updateBranch: !!node.viewerCanUpdateBranch,
      label: !!node.viewerCanLabel,
      assign: !!node.viewerCanAssign,
    },
    mergeStateStatus: node.mergeStateStatus || 'UNKNOWN', // BEHIND | BLOCKED | CLEAN | DIRTY | DRAFT | HAS_HOOKS | UNSTABLE | UNKNOWN
    mergeable: node.mergeable || 'UNKNOWN',
    comments: node.totalCommentsCount || 0,
    commitCount: (node.allCommits && node.allCommits.totalCount) || 0,
    reviewDecision: node.reviewDecision || null,
    head: node.headRefName || '',
    headOid: node.headRefOid || '',
    base: node.baseRefName || '',
    crossRepository: !!node.isCrossRepository,
    checks: (commit && commit.statusCheckRollup && commit.statusCheckRollup.state) || null,
    reactions: reactions(node.reactionGroups),
    reviewers: reviewers(node),
    assignees: ((node.assignees && node.assignees.nodes) || []).filter(a => !!a).map(a => ({ id: a!.id, login: a!.login, avatar: a!.avatarUrl || null })),
    labels: ((node.labels && node.labels.nodes) || []).filter(l => !!l).map(l => ({ id: l!.id, name: l!.name, color: l!.color || '', description: l!.description || '' })),
    pendingReviewId: (pending && pending.id) || null,
  };
}

// --- Reading ---

/** The repository the folder's remote names, then one GraphQL read with owner and name filled in. */
async function read(
  dir: string,
  remote: string | null | undefined,
  query: string,
  variables: Record<string, unknown> = {},
  timeoutMs: number = pr.READ_TIMEOUT_MS,
): Promise<{ failure: Failure; target?: Target; data?: undefined } | { failure?: undefined; target: Target; data: GraphqlData }> {
  const { target, failure } = await pr.targetFor(dir, remote || null) as { target?: Target; failure?: Failure };
  if (failure) return { failure };
  const answer = await pr.graphql(target as Target, query, { owner: (target as Target).owner, repo: (target as Target).repo, ...variables }, timeoutMs) as
    { ok: true; data: GraphqlData } | ({ ok: false } & Failure);
  if (!answer.ok) return { failure: answer, target: target as Target };
  return { target: target as Target, data: answer.data };
}

function pullRequestOf(data: GraphqlData | undefined) {
  return data && data.repository && data.repository.pullRequest;
}

const NOT_FOUND = { error: 'GitHub does not know this repository or pull request, or your account cannot see it.', code: 'not-found' };
const BAD_NUMBER = { error: 'Not a pull request number', code: 'bad-request' };

function validQuery(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.length <= MAX_QUERY);
}

interface PullRequestParams { remote?: string | null; number?: unknown; after?: string | null }

/**
 * The conversation: the pull request itself (description, sidebar, what the
 * account may do), one page of its timeline, oldest first, and its review
 * threads. With `after` only the next page of the timeline comes.
 */
export async function conversation(dir: string, { remote = null, number, after = null }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  if (!pr.validCursor(after)) return { error: 'Not a page cursor', code: 'bad-request' };
  const full = !after;
  const { failure, data } = await read(dir, remote, CONVERSATION_QUERY, { number: n, after: after || null, full });
  if (failure) return failure;
  const node = pullRequestOf(data);
  if (!node) return NOT_FOUND;
  const connection = node.timelineItems || {};
  const result: {
    ok: true;
    number: number;
    timeline: { items: NonNullable<ReturnType<typeof timelineItem>>[]; totalCount: number; hasNextPage: boolean; endCursor: string | null };
    pr?: ReturnType<typeof pullRequestHead>;
    threads?: ReturnType<typeof thread>[];
  } = {
    ok: true,
    number: n,
    timeline: {
      items: (connection.nodes || []).map(timelineItem).filter((item): item is NonNullable<typeof item> => !!item),
      // totalCount counts every kind of event, filteredCount only the kinds asked for.
      totalCount: connection.filteredCount || 0,
      hasNextPage: !!(connection.pageInfo && connection.pageInfo.hasNextPage),
      endCursor: (connection.pageInfo && connection.pageInfo.endCursor) || null,
    },
  };
  if (full) {
    result.pr = pullRequestHead(node);
    result.threads = ((node.reviewThreads && node.reviewThreads.nodes) || []).filter((t): t is ThreadNode => !!t).map(thread);
  }
  return result;
}

/** The pull request's commits, oldest first: at most the 250 GitHub lists. */
export async function commits(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const list: {
    oid: string | undefined;
    short: string;
    headline: string;
    body: string;
    date: string | null;
    author: string;
    avatar: string | null;
    url: string;
    checks: string | null;
  }[] = [];
  let after: string | null | undefined = null;
  let totalCount = 0;
  let hasNextPage = false;
  for (let page = 0; page < MAX_COMMIT_PAGES; page++) {
    const { failure, data } = await read(dir, remote, COMMITS_QUERY, { number: n, after });
    if (failure) return failure;
    const node = pullRequestOf(data);
    if (!node) return NOT_FOUND;
    const connection: Connection<{ commit?: CommitNode | null }> = node.commits || {};
    totalCount = connection.totalCount || 0;
    for (const item of connection.nodes || []) {
      const c = item && item.commit;
      if (!c) continue;
      list.push({
        oid: c.oid,
        short: c.abbreviatedOid || String(c.oid || '').slice(0, 7),
        headline: c.messageHeadline || '',
        body: c.messageBody || '',
        date: c.committedDate || null,
        author: (c.author && ((c.author.user && c.author.user.login) || c.author.name)) || 'unknown',
        avatar: (c.author && c.author.user && c.author.user.avatarUrl) || null,
        url: c.url || '',
        checks: (c.statusCheckRollup && c.statusCheckRollup.state) || null,
      });
    }
    hasNextPage = !!(connection.pageInfo && connection.pageInfo.hasNextPage);
    after = connection.pageInfo && connection.pageInfo.endCursor;
    if (!hasNextPage || !after) break;
  }
  return { ok: true, number: n, commits: list, totalCount, truncated: hasNextPage };
}

/** One commit's files, each with its patch, in the shape of a pull request's files. */
export async function commitFiles(dir: string, { remote = null, sha }: { remote?: string | null; sha?: unknown } = {}) {
  if (typeof sha !== 'string' || !/^[0-9a-f]{40}$/.test(sha)) return { error: 'Not a commit hash', code: 'bad-request' };
  const { target, failure } = await pr.targetFor(dir, remote || null) as { target?: Target; failure?: Failure };
  if (failure) return failure;
  const t = target as Target;
  let result: GhResult;
  try {
    result = await pr.run([
      'api', '--hostname', t.host, '--paginate',
      `repos/${t.owner}/${t.repo}/commits/${sha}?per_page=100`,
      '--jq', '.files[] | {filename, previous_filename, status, additions, deletions, patch}',
    ], { timeoutMs: pr.FILES_TIMEOUT_MS });
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) return pr.ghFailure(result, t) as Failure;
  return { ok: true, sha, ...pr.parseFileLines(result.stdout) };
}

/**
 * pass, fail, pending, skipped or cancelled, the way gh pr checks sorts them:
 * a neutral conclusion passes, a required action or a timeout fails.
 */
export function checkBucket(kind: string, status: string, conclusion: string | null) {
  if (kind === 'status') {
    if (status === 'SUCCESS') return 'pass';
    if (status === 'FAILURE' || status === 'ERROR') return 'fail';
    return 'pending';
  }
  if (status !== 'COMPLETED') return 'pending';
  if (conclusion === 'SUCCESS' || conclusion === 'NEUTRAL') return 'pass';
  if (conclusion === 'SKIPPED') return 'skipped';
  if (conclusion === 'CANCELLED') return 'cancelled';
  if (conclusion === 'STALE') return 'pending';
  return 'fail';
}

export function checkOf(node: CheckNode | null | undefined): Check | null {
  if (!node) return null;
  if (node.__typename === 'CheckRun') {
    const suite = node.checkSuite || {};
    const run = suite.workflowRun || null;
    const status = node.status || 'QUEUED';
    const conclusion = node.conclusion || null;
    return {
      kind: 'run',
      // A GitHub Actions check run's id is its job's id.
      id: node.databaseId || null,
      name: node.name || '',
      title: node.title || '',
      group: (run && run.workflow && run.workflow.name) || (suite.app && suite.app.name) || '',
      app: (suite.app && suite.app.name) || '',
      runId: (run && run.databaseId) || null,
      event: (run && run.event) || '',
      status,
      conclusion,
      bucket: checkBucket('run', status, conclusion),
      startedAt: node.startedAt || null,
      completedAt: node.completedAt || null,
      url: node.detailsUrl || '',
      required: !!node.isRequired,
      // The log and the re-runs are GitHub Actions' only.
      actions: !!(run && run.databaseId),
    };
  }
  if (node.__typename === 'StatusContext') {
    const state = node.state || 'PENDING';
    return {
      kind: 'status',
      id: null,
      name: node.context || '',
      title: node.description || '',
      group: '',
      app: '',
      runId: null,
      event: '',
      status: state,
      conclusion: null,
      bucket: checkBucket('status', state, null),
      startedAt: node.createdAt || null,
      completedAt: null,
      url: node.targetUrl || '',
      required: !!node.isRequired,
      actions: false,
    };
  }
  return null;
}

/**
 * The latest of each check, as GitHub's Checks tab and gh pr checks show
 * them: one commit can carry several runs of the same workflow (a push, a
 * reopen, a re-run), each with the same jobs. Same kind, group, name and
 * event: the one started last stays.
 */
export function latestChecks(list: Check[]): Check[] {
  const latest = new Map<string, Check>();
  for (const check of list) {
    const key = `${check.kind}|${check.group}|${check.name}|${check.event}`;
    const kept = latest.get(key);
    const newer = !kept
      || String(check.startedAt || '') > String(kept.startedAt || '')
      || (String(check.startedAt || '') === String(kept.startedAt || '') && Number(check.id || 0) > Number(kept.id || 0));
    if (newer) latest.set(key, check);
  }
  // In GitHub's order, the first of each kept where it first came.
  const kept = new Set(latest.values());
  return list.filter(check => kept.has(check));
}

function checksSummary(list: Check[]) {
  const summary: Record<string, number> = { pass: 0, fail: 0, pending: 0, skipped: 0, cancelled: 0 };
  for (const check of list) summary[check.bucket] = (summary[check.bucket] || 0) + 1;
  return summary;
}

/** The checks of the pull request's last commit, as GitHub's Checks tab lists them, with a count per state. */
export async function checks(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const list: Check[] = [];
  let after: string | null | undefined = null;
  let rollup: string | null = null;
  let headOid = '';
  let hasNextPage = false;
  for (let page = 0; page < MAX_CHECK_PAGES; page++) {
    const { failure, data } = await read(dir, remote, CHECKS_QUERY, { number: n, after });
    if (failure) return failure;
    const node = pullRequestOf(data);
    if (!node) return NOT_FOUND;
    headOid = node.headRefOid || headOid;
    const commit = node.commits && node.commits.nodes && node.commits.nodes[0] && node.commits.nodes[0].commit;
    const status = commit && commit.statusCheckRollup;
    if (!status) break;
    rollup = status.state || null;
    const connection: Connection<CheckNode> = status.contexts || {};
    for (const item of connection.nodes || []) {
      const check = checkOf(item);
      if (check) list.push(check);
    }
    hasNextPage = !!(connection.pageInfo && connection.pageInfo.hasNextPage);
    after = connection.pageInfo && connection.pageInfo.endCursor;
    if (!hasNextPage || !after) break;
  }
  const shown = latestChecks(list);
  return { ok: true, number: n, headOid, rollup, checks: shown, summary: checksSummary(shown), truncated: hasNextPage };
}

/**
 * A job's log as plain lines: no colours, no timestamp in front of each line
 * (unless `timestamps`, for the Actions view's own toggle), at most the last
 * MAX_LOG_BYTES.
 */
export function cleanLog(text: unknown, maxBytes: number = MAX_LOG_BYTES, { timestamps = false }: { timestamps?: boolean } = {}) {
  let log = String(text || '').replace(/^\uFEFF/, '');
  let truncated = false;
  if (Buffer.byteLength(log) > maxBytes) {
    const buffer = Buffer.from(log);
    log = buffer.subarray(buffer.length - maxBytes).toString('utf8');
    const newline = log.indexOf('\n');
    if (newline >= 0) log = log.slice(newline + 1);
    truncated = true;
  }
  log = log
    .replace(/\r\n/g, '\n')
    .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
    .split('\n')
    .map(line => (timestamps ? line.replace(/^\uFEFF/, '') : line.replace(/^\uFEFF?\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, '')))
    .join('\n');
  return { text: log, truncated };
}

export function validJobId(value: unknown): number | null {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * gh's answer for a log's REST path. A recent gh holds back an answer with
 * terminal escapes (a log's colours) unless told to let them through, and an
 * older one knows no such flag: so it is asked for only when gh names it.
 * cleanLog takes the escapes off.
 */
export async function readLog(target: Target, apiPath: string): Promise<GhResult> {
  const args = ['api', '--hostname', target.host, apiPath];
  let result: GhResult = await pr.run(args, { timeoutMs: pr.FILES_TIMEOUT_MS });
  if (result.code !== 0 && /--allow-escape-sequences/.test(`${result.stderr || ''}${result.stdout || ''}`)) {
    result = await pr.run([...args, '--allow-escape-sequences'], { timeoutMs: pr.FILES_TIMEOUT_MS });
  }
  return result;
}

/** The log of one GitHub Actions job (once it has finished: GitHub keeps none of a running one). */
export async function jobLog(dir: string, { remote = null, jobId, timestamps = false }: { remote?: string | null; jobId?: unknown; timestamps?: unknown } = {}) {
  const id = validJobId(jobId);
  if (!id) return { error: 'Not a job', code: 'bad-request' };
  const { target, failure } = await pr.targetFor(dir, remote || null) as { target?: Target; failure?: Failure };
  if (failure) return failure;
  const t = target as Target;
  let result: GhResult;
  try {
    result = await readLog(t, `repos/${t.owner}/${t.repo}/actions/jobs/${id}/logs`);
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) {
    const failed = pr.ghFailure(result, t) as Failure;
    if (failed.code === 'not-found') return { error: 'GitHub has no log of this job, or not yet: a log comes once the job has finished.', code: 'not-found' };
    return failed;
  }
  return { ok: true, jobId: id, ...cleanLog(result.stdout, MAX_LOG_BYTES, { timestamps: timestamps === true }) };
}

/** Which files of the pull request this account marked as viewed (or whose viewed mark a new change dismissed). */
export async function viewed(dir: string, { remote = null, number }: PullRequestParams = {}) {
  const n = pr.validNumber(number);
  if (!n) return BAD_NUMBER;
  const states: Record<string, string> = {};
  let after: string | null | undefined = null;
  for (let page = 0; page < MAX_VIEWED_PAGES; page++) {
    const { failure, data } = await read(dir, remote, VIEWED_QUERY, { number: n, after });
    if (failure) return failure;
    const node = pullRequestOf(data);
    if (!node) return NOT_FOUND;
    const connection = node.files || {};
    for (const file of connection.nodes || []) {
      if (file && file.path && file.viewerViewedState && file.viewerViewedState !== 'UNVIEWED') states[file.path] = file.viewerViewedState;
    }
    const more = !!(connection.pageInfo && connection.pageInfo.hasNextPage);
    after = connection.pageInfo && connection.pageInfo.endCursor;
    if (!more || !after) break;
  }
  return { ok: true, number: n, viewed: states };
}

/** The repository's branches matching `query` (at most 100, by name) and its default branch, for Change base. */
export async function branches(dir: string, { remote = null, query = null }: { remote?: string | null; query?: unknown } = {}) {
  if (!validQuery(query)) return { error: 'Not a branch search', code: 'bad-request' };
  const { failure, data } = await read(dir, remote, BRANCHES_QUERY, { query: query || null });
  if (failure) return failure;
  const repository = (data as GraphqlData).repository;
  const refs = repository.refs || {};
  const defaultBranch = (repository.defaultBranchRef && repository.defaultBranchRef.name) || null;
  const names = (refs.nodes || []).filter(r => !!r).map(r => (r as { name?: string }).name).filter((name): name is string => !!name);
  // The default branch is offered even when it is not among the first 100 by name.
  if (defaultBranch && !names.includes(defaultBranch) && (!query || defaultBranch.toLowerCase().includes(String(query).toLowerCase()))) names.unshift(defaultBranch);
  return { ok: true, defaultBranch, branches: names, totalCount: refs.totalCount || 0 };
}

/** What the sidebar can add: the repository's labels, or the people who may be assigned or asked to review. */
export async function candidates(dir: string, { remote = null, kind, query = null }: { remote?: string | null; kind?: unknown; query?: unknown } = {}) {
  if (kind !== 'labels' && kind !== 'users') return { error: 'Only labels and users are offered', code: 'bad-request' };
  if (!validQuery(query)) return { error: 'Not a search', code: 'bad-request' };
  const { failure, data } = await read(dir, remote, kind === 'labels' ? LABELS_QUERY : USERS_QUERY, { query: query || null });
  if (failure) return failure;
  const repository = (data as GraphqlData).repository;
  const connection: Connection<{ id?: string; name?: string | null; login?: string; color?: string | null; description?: string | null; avatarUrl?: string | null }> =
    (kind === 'labels' ? repository.labels : repository.assignableUsers) || {};
  const items = (connection.nodes || []).filter(node => !!node).map(node => (kind === 'labels'
    ? { id: node!.id, name: node!.name, color: node!.color || '', description: node!.description || '' }
    : { id: node!.id, login: node!.login, name: node!.name || '', avatar: node!.avatarUrl || null }));
  return { ok: true, kind, items, totalCount: connection.totalCount || 0 };
}

/** GitHub's own HTML for a text being written, for the editor's Preview: mentions and #references as on GitHub. */
export async function renderMarkdown(dir: string, { remote = null, text }: { remote?: string | null; text?: unknown } = {}) {
  if (typeof text !== 'string' || text.length > MAX_MARKDOWN) return { error: 'The text is longer than GitHub allows', code: 'bad-request' };
  if (!text.trim()) return { ok: true, html: '' };
  const { target, failure } = await pr.targetFor(dir, remote || null) as { target?: Target; failure?: Failure };
  if (failure) return failure;
  const t = target as Target;
  let result: GhResult;
  try {
    result = await pr.run(['api', '--hostname', t.host, '--method', 'POST', 'markdown', '--input', '-'], {
      input: JSON.stringify({ text, mode: 'gfm', context: `${t.owner}/${t.repo}` }),
    });
  } catch (err) {
    return pr.thrownFailure(err) as Failure;
  }
  if (result.code !== 0) return pr.ghFailure(result, t) as Failure;
  return { ok: true, html: result.stdout };
}

// for actions.js: readLog, validJobId. Exported for tests: timelineItem, thread, pullRequestHead,
// reviewers, checkOf, checkBucket, latestChecks, cleanLog, reactions and the constants below.
export { timelineItem, thread, pullRequestHead, reviewers, reactions, CONVERSATION_QUERY, COMMITS_QUERY, CHECKS_QUERY, TIMELINE_TYPES, MAX_LOG_BYTES, MAX_MARKDOWN };
