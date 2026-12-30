// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GraphQL reads of an open pull request (pull-request-detail.ts).

const TIMELINE_PAGE = 100;

export const TIMELINE_TYPES = [
  'ISSUE_COMMENT',
  'PULL_REQUEST_REVIEW',
  'PULL_REQUEST_COMMIT',
  'HEAD_REF_FORCE_PUSHED_EVENT',
  'BASE_REF_CHANGED_EVENT',
  'RENAMED_TITLE_EVENT',
  'CLOSED_EVENT',
  'REOPENED_EVENT',
  'MERGED_EVENT',
  'READY_FOR_REVIEW_EVENT',
  'CONVERT_TO_DRAFT_EVENT',
  'REVIEW_REQUESTED_EVENT',
  'REVIEW_REQUEST_REMOVED_EVENT',
  'REVIEW_DISMISSED_EVENT',
  'LABELED_EVENT',
  'UNLABELED_EVENT',
  'ASSIGNED_EVENT',
  'UNASSIGNED_EVENT',
  'HEAD_REF_DELETED_EVENT',
  'HEAD_REF_RESTORED_EVENT',
];

// --- Queries ---

const REACTIONS = 'reactionGroups { content viewerHasReacted reactors { totalCount } }';
const MESSAGE = `id url body bodyHTML createdAt lastEditedAt authorAssociation
          author { login avatarUrl }
          viewerCanUpdate viewerCanDelete viewerCanReact viewerDidAuthor
          ${REACTIONS}`;
const REVIEWER = '__typename ... on User { login avatarUrl } ... on Team { name slug } ... on Bot { login } ... on Mannequin { login }';
const ASSIGNEE = '... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Organization { login }';

export const CONVERSATION_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String, $full: Boolean!) {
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

export const COMMITS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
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

export const CHECKS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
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

export const VIEWED_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      files(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { path viewerViewedState }
      }
    }
  }
}`;

export const BRANCHES_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, query: $query, orderBy: { field: ALPHABETICAL, direction: ASC }) {
      totalCount
      nodes { name }
    }
  }
}`;

export const LABELS_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    labels(first: 100, query: $query, orderBy: { field: NAME, direction: ASC }) {
      totalCount
      nodes { id name color description }
    }
  }
}`;

// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- the text of a GraphQL query with variables, and no secret
export const USERS_QUERY = `query($owner: String!, $repo: String!, $query: String) {
  repository(owner: $owner, name: $repo) {
    assignableUsers(first: 100, query: $query) {
      totalCount
      nodes { id login name avatarUrl }
    }
  }
}`;
