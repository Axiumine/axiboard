// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pull requests of a made-up repository, for the tests of their list.
import type { PullRequest, PullRequestRepo } from './model';

export const pullRequest = (number: number, more: Partial<PullRequest> = {}): PullRequest => ({
  id: `PR_${number}`,
  number,
  title: `Change ${number}`,
  url: `https://github.com/acme/widgets/pull/${number}`,
  state: 'OPEN',
  isDraft: false,
  author: 'ann',
  authorAvatar: null,
  viewerDidAuthor: false,
  createdAt: `2026-03-${String(number).padStart(2, '0')}T10:00:00Z`,
  updatedAt: '2026-03-20T10:00:00Z',
  closedAt: null,
  mergedAt: null,
  head: `change-${number}`,
  base: 'main',
  headOid: 'a'.repeat(40),
  crossRepository: false,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  mergeable: 'MERGEABLE',
  reviewDecision: null,
  checks: null,
  ...more,
});

export const repository = (more: Partial<PullRequestRepo> = {}): PullRequestRepo => ({ nameWithOwner: 'acme/widgets', url: 'https://github.com/acme/widgets', permission: 'WRITE', canWrite: true, mergeMethods: ['merge'], defaultMethod: 'merge', deleteBranchOnMerge: false, ...more });
