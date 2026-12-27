// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's Management pages: what main answers (actions.js) and what
// the view keeps, typed from how actions-manage-view.js reads them.

import type { ReactNode } from 'react';
import type { ColumnKey } from './pending-model';

export type ManagePage = 'caches' | 'runners' | 'pending' | 'deployments';

export interface Notice {
  kind: 'ok' | 'error' | 'busy';
  text: string;
}

/** An answer of main's actions.js: { ok: true, ... } or { error, code? }. */
export interface Failure {
  ok?: false;
  error?: string;
  code?: string;
}
export interface RateInfo {
  remaining: number;
  resetAt?: string;
}
type Rated = { rate?: RateInfo };

export interface Cache {
  id: number;
  key: string;
  ref: string;
  size: number;
  version: string;
  createdAt?: string | null;
  lastAccessedAt?: string | null;
}
export interface CachesAnswer extends Rated {
  ok: true;
  caches: Cache[];
  total?: number;
  perPage?: number;
  usage?: { count: number; size: number } | null;
}

export interface RunnerLabel {
  name: string;
  custom?: boolean;
}
export interface Runner {
  id: number | string;
  name: string;
  os: string;
  status: string;
  ephemeral?: boolean;
  labels: RunnerLabel[];
}
export interface RunnersAnswer extends Rated {
  ok: true;
  admin?: boolean;
  runners?: Runner[];
}

/** A job (or a whole run) that has not started: actions-pending.ts's PendingJob. */
export interface PendingJob {
  key: string;
  runId: number;
  attempt: number;
  jobId: number | null;
  workflow: string;
  title: string;
  job: string;
  branch: string;
  event: string;
  actor: string;
  labels: string[];
  state: string;
  reason: string;
  url: string;
  since: string;
}
export interface PendingAnswer extends Rated {
  ok: true;
  owner: string;
  repo: string;
  jobs: PendingJob[];
  /** How many unfinished runs were looked at, and whether there were more. */
  runs: number;
  truncated: boolean;
  /** False when some runner the repository may use could not be read. */
  runnersComplete: boolean;
}

export interface Deployment {
  id?: number | string;
  environment: string;
  state?: string;
  status?: string;
  ref?: string | null;
  sha: string;
  creator?: string | null;
  createdAt?: string | null;
  environmentUrl?: string | null;
  logUrl?: string | null;
  actions?: { runId: number | string; jobId?: number | string | null } | null;
}
export interface DeploymentEnvironment {
  name: string;
  active?: {
    ref?: string | null;
    sha: string;
    createdAt?: string | null;
    creator?: string | null;
    environmentUrl?: string | null;
  } | null;
}
export interface DeploymentsAnswer extends Rated {
  ok: true;
  totalCount?: number;
  environments?: DeploymentEnvironment[];
  deployments?: Deployment[];
  hasNextPage?: boolean;
  endCursor?: string | null;
}

/** One thing read from GitHub: what it said, or why it could not, and whether it is being read. */
export interface Entry<T> {
  data: T | null;
  error: string | null;
  errorCode: string | null;
  loading: boolean;
  loadedAt: number;
  request: number;
}

export interface CacheOptions {
  ref: string;
  key: string;
  sort: string;
  direction: 'asc' | 'desc';
  page: number;
}

export interface ManageSnapshot {
  page: ManagePage;
  caches: { opts: CacheOptions; entry: Entry<CachesAnswer> };
  runners: Entry<RunnersAnswer>;
  pending: { entry: Entry<PendingAnswer>; columns: ColumnKey[] };
  deployments: { environment: string | null; entry: Entry<DeploymentsAnswer>; more: DeploymentsAnswer[] };
  /** The dialog on screen (a confirmation of a change): drawn beside the page, as a portal over the window. */
  dialog?: { key: number; node: ReactNode } | null;
}

/** What the Actions tab around the pages gives them (the tab itself is another part). */
export interface ManageHost {
  projectId: string;
  repoPath: string;
  /** The remote the tab shows, or null for its first. */
  remote(): string | null;
  /** Whether the account may change things in this repository (repo.canWrite). */
  canWrite(): boolean;
  setNotice(notice: Notice | null): void;
  /** The rate budget GitHub reported (the tab's polling reads it). */
  setRate(rate: RateInfo): void;
  /** A page was read: the tab schedules the next read (actSchedule). */
  loaded(): void;
  /** A dialog is open: the tab holds back its polling. */
  setDialogOpen(open: boolean): void;
  /** After a change: read the page again soon (actRefreshSoon). */
  refreshSoon(): void;
  /** A deployment's log on GitHub Actions: the run or job page (actGo). */
  openRun(page: { kind: 'run'; runId: number; attempt: null; tab: 'summary' } | { kind: 'job'; runId: number; jobId: number; attempt: null }): void;
  /** "Try again" on an error: read the workflows and the page again (actRefresh). */
  retry(): void;
  /** GitHub's own page, in the app (actOpenGitHubPage). */
  openGitHubPage(page: string): void;
  /** The link, commit and browser buttons of a deployment (actOnRunClick). */
  openLink(act: 'link-view' | 'link-browser' | 'open-commit', target: { url?: string; title?: string; sha?: string }): void;
}
