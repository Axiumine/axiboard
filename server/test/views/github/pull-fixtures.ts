// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up pull requests and what the tests of their views share: the contexts of a change and a mounted screen.
import type { TestContext } from 'node:test';
import type { ReactNode } from 'react';
import type { PullRequest, PullRequestCheck, PullRequestCommit, PullRequestFile, PullRequestHead, PullRequestMessage, PullRequestRepo, ReviewThread } from '@axiboard/shared/remote/dto-review';
import type { MessageContext } from '../../../src/views/github/message-actions';
import type { PullContext } from '../../../src/views/github/pull-actions';
import type { Harnessed } from '../../support/forges';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';

/** Whole commit ids: the engine takes no short one. */
export const HEAD_OID = 'abc0000000000000000000000000000000000000';
export const COMMIT_OID = '0123abcdef000000000000000000000000000000';

export const aPull = (over: Partial<PullRequest> = {}): PullRequest => ({
  id: 'PR_1',
  number: 1,
  title: 'Add a thing',
  url: 'https://example.test/o/r/pull/1',
  state: 'OPEN',
  isDraft: false,
  createdAt: '2026-01-02T00:00:00Z',
  closedAt: null,
  mergedAt: null,
  author: 'ann',
  head: 'feature',
  headOid: HEAD_OID,
  base: 'main',
  crossRepository: false,
  additions: 1,
  deletions: 0,
  changedFiles: 1,
  mergeable: 'MERGEABLE',
  reviewDecision: null,
  checks: null,
  viewerDidAuthor: false,
  ...over,
});

export const aRepo = (over: Partial<PullRequestRepo> = {}): PullRequestRepo => ({
  nameWithOwner: 'o/r',
  url: 'https://example.test/o/r',
  permission: 'ADMIN',
  canWrite: true,
  mergeMethods: ['merge', 'squash'],
  defaultMethod: 'squash',
  deleteBranchOnMerge: false,
  ...over,
});

export const aHead = (over: Partial<PullRequestHead> = {}): PullRequestHead => ({
  id: 'PR_H',
  number: 5,
  title: 'Teach the thing',
  url: 'https://example.test/o/r/pull/5',
  state: 'OPEN',
  isDraft: false,
  body: 'Body text',
  bodyHtml: '',
  author: 'ann',
  avatar: null,
  association: 'MEMBER',
  createdAt: null,
  editedAt: null,
  mine: false,
  can: { update: true, react: true, close: true, reopen: true, updateBranch: true, label: true, assign: true },
  mergeStateStatus: 'CLEAN',
  mergeable: 'MERGEABLE',
  reviewDecision: null,
  head: 'feature',
  headOid: HEAD_OID,
  base: 'main',
  crossRepository: false,
  checks: null,
  reactions: [],
  reviewers: [],
  assignees: [],
  labels: [],
  pendingReviewId: null,
  ...over,
});

export const aMessage = (over: Partial<PullRequestMessage> = {}): PullRequestMessage => ({
  kind: 'comment',
  id: 'C1',
  url: 'https://example.test/c/1',
  author: 'bob',
  avatar: null,
  association: 'NONE',
  body: 'Looks fine',
  bodyHtml: '',
  createdAt: null,
  editedAt: null,
  mine: false,
  can: { update: true, delete: true, minimize: true, react: true },
  minimized: null,
  reactions: [],
  ...over,
});

export const aThread = (over: Partial<ReviewThread> = {}): ReviewThread => ({
  id: 'T1',
  path: 'src/a.ts',
  line: 3,
  resolved: false,
  outdated: false,
  resolvedBy: null,
  can: { resolve: true, unresolve: true, reply: true },
  reviewId: null,
  diffHunk: '@@ -1 +1 @@\n-a\n+b',
  comments: [aMessage({ kind: 'review-comment', id: 'RC1', author: 'cat' })],
  ...over,
});

export const aFile = (over: Partial<PullRequestFile> = {}): PullRequestFile => ({
  path: 'a.ts',
  oldPath: null,
  status: 'modified',
  insertions: 2,
  deletions: 1,
  patch: '@@ -1 +1 @@\n-a\n+b\n',
  ...over,
});

export const aCommit = (over: Partial<PullRequestCommit> = {}): PullRequestCommit => ({
  oid: COMMIT_OID,
  short: '0123abc',
  headline: 'Fix it',
  body: '',
  date: '2026-01-02T10:00:00Z',
  author: 'ann',
  avatar: null,
  url: 'https://example.test/commit',
  checks: null,
  ...over,
});

export const aCheck = (over: Partial<PullRequestCheck> = {}): PullRequestCheck => ({
  kind: 'run',
  id: 11,
  name: 'build',
  title: '',
  group: 'CI',
  app: 'actions',
  runId: 7,
  event: 'push',
  status: 'COMPLETED',
  conclusion: 'success',
  bucket: 'pass',
  startedAt: null,
  completedAt: null,
  url: 'https://example.test/check',
  required: false,
  actions: true,
  ...over,
});

export const contextOf = (h: Harnessed, repo: PullRequestRepo = aRepo()): PullContext => ({ link: h.link, dialogs: h.dialogs, copy: h.copy, change: h.change, ref: h.ref, repo });

export const messageContextOf = (h: Harnessed, head: PullRequestHead = aHead()): MessageContext => ({ ...contextOf(h), head });

/** The parameters of each edit sent, oldest first. */
export const editsOf = (h: Harnessed): unknown[] => h.link.callsOf('edit-pull-request').map((params) => params[2]);

/** A shell whose dialogs answer from the harness's script. */
export function hostsFor(h: Harnessed): Hosts {
  const hosts = createHosts(h.link, 'github.pulls', { projectId: 'p1' });
  return { ...hosts, dialogs: { ...hosts.dialogs, dialogs: h.dialogs } };
}

export async function mount(t: TestContext, node: ReactNode, h: Harnessed): Promise<Rendered> {
  const screen = await renderInShell(node, hostsFor(h), { width: 140, height: 40 });
  t.after(screen.destroy);
  return screen;
}
