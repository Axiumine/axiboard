// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up issues of GitHub and GitLab, for the tests of their pages.
import type { IssueHead, IssueMessage } from '@/gitlab/model';
import type { PullRequestMessage } from '@axiboard/shared/remote/dto-review';
import type { GithubIssueHead } from './model';

export const githubMessage = (id: string, more: Partial<PullRequestMessage> = {}): PullRequestMessage => ({
  kind: 'comment',
  id,
  url: `https://github.com/acme/widgets/issues/12#${id}`,
  author: 'ann',
  avatar: null,
  association: 'NONE',
  body: `Text of ${id}`,
  bodyHtml: '',
  createdAt: null,
  editedAt: null,
  mine: false,
  can: { update: true, delete: true, minimize: true, react: true },
  minimized: null,
  reactions: [],
  ...more,
});

export const githubIssue = (more: Partial<GithubIssueHead> = {}): GithubIssueHead => ({
  id: 'I_12',
  number: 12,
  title: 'Login fails',
  url: 'https://github.com/acme/widgets/issues/12',
  state: 'OPEN',
  stateReason: null,
  locked: false,
  lockReason: null,
  pinned: false,
  createdAt: null,
  closedAt: null,
  message: githubMessage('I_12', { kind: 'description' }),
  commentCount: 1,
  labels: [],
  assignees: [],
  milestone: null,
  participants: { totalCount: 0, items: [] },
  can: { update: true, close: true, reopen: true, react: true, label: true, delete: true, write: true },
  ...more,
});

export const gitlabMessage = (id: string, more: Partial<IssueMessage> = {}): IssueMessage => ({
  kind: 'comment',
  id,
  url: `https://gitlab.example/acme/widgets/-/issues/12#note_${id}`,
  author: 'ann',
  authorName: 'Ann',
  avatar: null,
  body: `Text of ${id}`,
  createdAt: null,
  editedAt: null,
  mine: false,
  internal: false,
  can: { update: true, delete: true, react: true },
  reactions: [],
  ...more,
});

export const gitlabIssue = (more: Partial<IssueHead> = {}): IssueHead => ({
  number: 12,
  id: 'description',
  title: 'Login fails',
  url: 'https://gitlab.example/acme/widgets/-/issues/12',
  state: 'OPEN',
  locked: false,
  confidential: false,
  createdAt: null,
  closedAt: null,
  dueDate: null,
  weight: null,
  type: 'issue',
  reference: '#12',
  message: gitlabMessage('description'),
  commentCount: 1,
  labels: [],
  assignees: [],
  milestone: null,
  relatedMergeRequests: [],
  can: { update: true, close: true, reopen: true, react: true, write: true, delete: true, comment: true },
  ...more,
});
