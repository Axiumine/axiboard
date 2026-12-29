// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of the GitHub issue methods (get-issues, get-issue, edit-issue; src/main/remote-issues.ts and the
// modules issues.ts, issue-detail.ts and issue-edits.ts) and of get-project-forges (repo-forges.ts): JSON as call()
// sends it, so undefined comes as null. GitLab's issues are in dto-gitlab.ts.

import type { GitHubRemote, PullRequestMessage } from './dto-review';

/** Which services a project's repositories are on: `otherHosts` are the hosts the desktop cannot tell. */
export type RepoForges = { path: string; github: boolean; gitlab: boolean; otherHosts: string[] };
/** `isAsking`: glab has not said yet which of those hosts are GitLab servers, so it is to be asked again soon. */
export type ForgesAnswer = { ok?: boolean; error?: string; repositories?: RepoForges[]; isAsking?: boolean };

/** What every answer says of the repository read: the remote used and the ones there are. Codes: the pull requests', and issues-off. */
export type GithubIssueAnswer = { ok?: boolean; error?: string; code?: string; remote?: string; remotes?: GitHubRemote[] };

export type GithubIssueRow = {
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
};

/** get-issues: a page of the issues a GitHub search finds (`is:open label:bug`), with the counts of both states. */
export type GithubIssuesAnswer = GithubIssueAnswer & {
  query?: string;
  nameWithOwner?: string;
  items?: GithubIssueRow[];
  totalCount?: number;
  openCount?: number;
  closedCount?: number;
  hasNextPage?: boolean;
  endCursor?: string | null;
};

export type GithubIssueEvent = {
  kind: 'event';
  type: string;
  actor: string;
  createdAt: string | null;
  from?: string;
  to?: string;
  subject?: string;
  message?: string;
  label?: { name: string; color: string };
  /** A reference that closes the issue when it is merged. */
  willClose?: boolean;
};

export type GithubIssueHead = {
  id: string;
  number: number;
  title: string;
  url: string;
  state: 'OPEN' | 'CLOSED';
  stateReason: string | null;
  locked: boolean;
  lockReason: string | null;
  pinned: boolean;
  createdAt: string | null;
  closedAt: string | null;
  message: PullRequestMessage | null;
  commentCount: number;
  labels: { id: string; name: string; color: string; description: string }[];
  assignees: { id: string; login: string; name: string; avatar: string | null }[];
  milestone: { id: string; number: number; title: string; dueOn: string | null; state: string } | null;
  participants: { totalCount: number; items: { login: string; avatar: string | null }[] };
  /** What the signed-in account may do with the issue. */
  can: { update: boolean; close: boolean; reopen: boolean; react: boolean; label: boolean; delete: boolean; write: boolean };
};

/** get-issue: an issue (on the first page only) and one page of its timeline, oldest first. */
export type GithubIssueDetailAnswer = GithubIssueAnswer & {
  number?: number;
  issue?: GithubIssueHead;
  timeline?: { items: (PullRequestMessage | GithubIssueEvent)[]; totalCount: number; hasNextPage: boolean; endCursor: string | null };
};

/** get-issue-candidates: labels, people or open milestones; `id` is what edit-issue takes. */
export type GithubIssueCandidatesAnswer = GithubIssueAnswer & {
  items?: { id: string; name?: string; login?: string; title?: string; color?: string }[];
  /** How many there are: more than `items` when the list was cut at its first page. */
  totalCount?: number;
};

/** An issue template of a repository, as GitHub and GitLab offer them on the new issue page. */
export type IssueTemplate = { name: string; title: string; about: string; body: string };

/** get-issue-templates and get-gitlab-issue-templates; `repoId` (GitHub only) is what a new issue is made in. */
export type IssueTemplatesAnswer = GithubIssueAnswer & { repoId?: string; templates?: IssueTemplate[] };

export type GithubIssueEditAnswer = GithubIssueAnswer & { kind?: string; message?: string; result?: unknown };
