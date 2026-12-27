// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the run page and the job page read from window.api (actions.js in main
// normalises GitHub's answers) and what they ask of the tab around them.
import type { ReactNode } from 'react';

export interface PullRef {
  number: number;
}

export interface RunInfo {
  id: number;
  number: number;
  title: string;
  workflow: string;
  path: string;
  event: string;
  status: string | null;
  conclusion: string | null;
  branch?: string;
  sha: string;
  actor?: string;
  triggeringActor?: string;
  pullRequests?: PullRef[];
  attempt?: number;
  createdAt?: string | null;
  startedAt?: string | null;
  updatedAt?: string | null;
  url: string;
}

export interface StepInfo {
  number: number;
  name: string;
  status: string | null;
  conclusion: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface JobInfo {
  id: number;
  runId?: number;
  name: string;
  status: string | null;
  conclusion: string | null;
  createdAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  url?: string;
  sha?: string;
  labels: string[];
  runnerName?: string;
  runnerGroup?: string;
  steps: StepInfo[];
}

export interface Annotation {
  level: string;
  title?: string;
  message: string;
  path?: string;
  startLine?: number;
}
export type AnnotationEntry = Annotation[] | { items: Annotation[]; total?: number };

export interface Artifact {
  id: number;
  name: string;
  size: number;
  digest?: string | null;
  expiresAt?: string | null;
}

export interface PendingDeployment {
  environment: { id: number; name: string };
  canApprove?: boolean;
  reviewers?: { name?: string }[];
  waitTimer?: number;
  waitTimerStartedAt?: string | null;
}

export interface Approval {
  state: string;
  user: string;
  environments: string[];
  comment?: string;
}
export interface ConcurrencyGroup {
  name: string;
  members?: { runId: number | string; position?: number }[];
}
export interface WorkflowGraphInfo {
  jobs?: { key: string; name?: string; needs?: string[]; matrix?: boolean; uses?: string | null }[];
  error?: string;
  dynamic?: boolean;
}
export interface Rate {
  remaining: number;
  limit?: number;
  resetAt?: string | null;
}

export interface RunAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  rate?: Rate;
  run: RunInfo;
  jobs: JobInfo[];
  attempt?: number;
  attempts?: number;
  workflow?: WorkflowGraphInfo;
  annotations?: Record<string, AnnotationEntry>;
  artifacts?: Artifact[];
  pendingDeployments?: PendingDeployment[];
  approvals?: Approval[];
  concurrency?: ConcurrencyGroup[];
}

export interface JobAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  rate?: Rate;
  job: JobInfo;
  annotations?: Annotation[];
}
export interface StepLogAnswer {
  ok?: boolean;
  error?: string;
  pending?: boolean;
  text?: string;
  truncated?: boolean;
}

export interface Entry<T> {
  data: T | null;
  error: string | null;
  errorCode: string | null;
  loading: boolean;
  request: number;
}

export type StepLog = { loading: true } | { text: string; truncated: boolean } | { error: string | undefined; pending: boolean };

export type RunPageRef = { kind: 'run'; runId: number; attempt: number | null; tab: string } | { kind: 'job'; runId: number; jobId: number; attempt: number | null };

export interface Notice {
  kind: 'ok' | 'error' | 'busy';
  text: string;
}

export interface MenuItem {
  label?: string;
  /** An SVG string (ui/icons), as showContextMenu takes it. */ icon?: string;
  disabled?: boolean;
  danger?: boolean;
  sep?: boolean;
  onClick?: () => void;
}

export interface ConfirmRequest {
  title: string;
  body: ReactNode;
  primaryLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  params: Record<string, unknown> | ((dialog: HTMLElement) => Record<string, unknown>);
  after?: () => void;
}

/** What the run pages ask of the tab around them (the legacy view's own functions at call time). */
export interface RunHost {
  /** Go to another page ("open-job", the tabs), replacing the current one or not. */
  go(page: RunPageRef, opts?: { replace?: boolean }): void;
  back(): void;
  notice(notice: Notice | null): void;
  openWeb(url: string, title: string): void;
  menu(items: MenuItem[], anchor: HTMLElement): void;
  rate?(rate: Rate): void;
  /** Called after an edit: GitHub shows the change a moment later. */
  refreshSoon?(): void;
  /** Re-run jobs: the tab's own dialog (all jobs, the failed ones, or one job). */
  rerunDialog?(run: RunInfo, opts: { failedOnly?: boolean; jobId?: number; jobName?: string }): void;
  /** "Try again" on an error: the tab reads the workflows and the page again (actRefresh); without it the page reads itself again. */
  retry?(): void;
  /** The page was drawn again (actRepaintRun): the tab draws its sidebar again. */
  changed?(): void;
  /** A run or a job was read (the end of actLoadRun, actLoadJob): the tab schedules the next read. */
  loaded?(what: 'run' | 'job', answer: RunAnswer | JobAnswer | null): void;
  /** A dialog opened or closed: the tab holds back its polling meanwhile (state.dialogOpen). */
  dialog?(open: boolean): void;
}

export interface RunViewProps {
  projectId: string;
  repoPath: string;
  remote: string | null;
  canWrite: boolean;
  repo: { host: string; owner: string; repo: string } | null;
  page: RunPageRef;
  host: RunHost;
  /** Bumped by the tab's poll: reads the page again without blanking it. */
  refreshToken?: number;
  /**
   * Where the page keeps what it read and how it is shown, across visits (the
   * tab's repository data): the run and job entries are also put there as
   * `run:<id>@<attempt>` and `job:<id>`, which the tab's sidebar and polling read.
   */
  keep?: Map<string, unknown>;
}
