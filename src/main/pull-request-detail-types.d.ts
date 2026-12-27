// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What GitHub answers about an open pull request, and the checks as the view takes them.

/** A failure in the view's words: what pull-requests gives for an error. */
export interface Failure {
  error: string;
  code: string;
}

export interface Target {
  host: string;
  owner: string;
  repo: string;
}

export interface Actor {
  login?: string | null;
  avatarUrl?: string | null;
}

export interface ReactionGroup {
  content: string;
  viewerHasReacted?: boolean | null;
  reactors?: { totalCount: number } | null;
}

export interface Connection<T> {
  totalCount?: number | null;
  filteredCount?: number | null;
  pageInfo?: { hasNextPage?: boolean | null; endCursor?: string | null } | null;
  nodes?: (T | null)[] | null;
}

export interface MessageNode {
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

export interface ReviewerNode {
  __typename?: string;
  login?: string | null;
  avatarUrl?: string | null;
  name?: string | null;
  slug?: string | null;
}

export interface CommitNode {
  oid?: string;
  abbreviatedOid?: string | null;
  messageHeadline?: string | null;
  messageBody?: string | null;
  committedDate?: string | null;
  url?: string | null;
  author?: { name?: string | null; user?: { login?: string | null; avatarUrl?: string | null } | null } | null;
  statusCheckRollup?: { state?: string | null; contexts?: Connection<CheckNode> | null } | null;
}

export interface TimelineNode extends MessageNode {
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

export interface ThreadCommentNode extends MessageNode {
  diffHunk?: string | null;
  replyTo?: { id?: string | null } | null;
  pullRequestReview?: { id?: string | null } | null;
}

export interface ThreadNode {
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

export interface Review {
  state?: string | null;
  author?: Actor | null;
}

export interface Reviewer {
  kind: string;
  login: string;
  name: string;
  avatar?: string | null;
  state?: string;
}

export interface HeadNode extends MessageNode {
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

export interface CheckNode {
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

export interface Check {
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

export interface PullRequestData {
  id?: string;
  headRefOid?: string | null;
  timelineItems?: Connection<TimelineNode> | null;
  reviewThreads?: Connection<ThreadNode> | null;
  commits?: Connection<{ commit?: CommitNode | null }> | null;
  files?: Connection<{ path?: string; viewerViewedState?: string }> | null;
}

export interface RepositoryData {
  pullRequest?: (PullRequestData & HeadNode) | null;
  defaultBranchRef?: { name?: string | null } | null;
  refs?: Connection<{ name?: string }> | null;
  labels?: Connection<{ id?: string; name?: string; color?: string | null; description?: string | null }> | null;
  assignableUsers?: Connection<{ id?: string; login?: string; name?: string | null; avatarUrl?: string | null }> | null;
}

export interface GraphqlData {
  repository: RepositoryData;
}

export interface GhResult {
  code: number | null;
  stdout: string;
  stderr?: string;
}
