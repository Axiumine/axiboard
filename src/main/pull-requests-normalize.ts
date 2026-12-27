// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request and its repository as the list query answers them, in the view's shape.

import type { NormalizedPullRequest, PullRequestNode, RepositoryInfo, RepositoryNode } from './pull-requests-types';

const WRITE_PERMISSIONS = new Set<string | null>(['ADMIN', 'MAINTAIN', 'WRITE']);

const text = (value: string | null | undefined): string => value || '';
const amount = (value: number | null | undefined): number => value || 0;
const orNull = (value: string | null | undefined): string | null => value || null;

const checksOf = (node: PullRequestNode): string | null => orNull(node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state);

export function normalizePullRequest(node: PullRequestNode): NormalizedPullRequest {
  return {
    id: text(node.id),
    number: node.number,
    title: text(node.title),
    url: text(node.url),
    state: node.state, // OPEN | CLOSED | MERGED
    isDraft: !!node.isDraft,
    createdAt: orNull(node.createdAt),
    // What the search has read of it is read again once this moves on (pull-request-search.js).
    updatedAt: orNull(node.updatedAt),
    closedAt: orNull(node.closedAt),
    mergedAt: orNull(node.mergedAt),
    author: text(node.author?.login) || 'ghost',
    // The People filter's menu shows it.
    authorAvatar: orNull(node.author?.avatarUrl),
    head: text(node.headRefName),
    headOid: text(node.headRefOid),
    base: text(node.baseRefName),
    crossRepository: !!node.isCrossRepository,
    additions: amount(node.additions),
    deletions: amount(node.deletions),
    changedFiles: amount(node.changedFiles),
    mergeable: text(node.mergeable) || 'UNKNOWN', // MERGEABLE | CONFLICTING | UNKNOWN
    reviewDecision: orNull(node.reviewDecision), // APPROVED | CHANGES_REQUESTED | REVIEW_REQUIRED
    checks: checksOf(node),
    viewerDidAuthor: !!node.viewerDidAuthor,
    // The pencil beside the title, Reopen in the "…" menu. The rest of what an
    // open pull request needs (merge state, counts) comes with its
    // conversation (pull-request-detail.js): computed by GitHub for each pull
    // request, it would make a page of 100 too slow for GitHub's time limit.
    viewerCanUpdate: !!node.viewerCanUpdate,
    viewerCanReopen: !!node.viewerCanReopen,
  };
}

function mergeMethodsOf(repository: RepositoryNode): string[] {
  const mergeMethods: string[] = [];
  if (repository.mergeCommitAllowed) mergeMethods.push('merge');
  if (repository.squashMergeAllowed) mergeMethods.push('squash');
  if (repository.rebaseMergeAllowed) mergeMethods.push('rebase');
  return mergeMethods;
}

export function repositoryInfo(repository: RepositoryNode): RepositoryInfo {
  const mergeMethods = mergeMethodsOf(repository);
  const preferred = text(repository.viewerDefaultMergeMethod).toLowerCase();
  const permission = orNull(repository.viewerPermission);
  return {
    nameWithOwner: text(repository.nameWithOwner),
    url: text(repository.url),
    permission,
    canWrite: WRITE_PERMISSIONS.has(permission),
    mergeMethods,
    defaultMethod: mergeMethods.includes(preferred) ? preferred : orNull(mergeMethods[0]),
    deleteBranchOnMerge: !!repository.deleteBranchOnMerge,
  };
}
