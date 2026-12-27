// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions tab reads from window.api (actions.js in main normalises
// GitHub's answers) and keeps per project and repository.
import type * as AM from '../../../../../shared/src/actions-model';

export type Project = { id: string; name?: string; root?: string; folders?: { path: string }[] };
export interface Repository {
  path: string;
  git?: boolean;
  label?: string;
  title?: string;
  colorKey?: string;
}
export interface Remote {
  name: string;
  slug: string;
}
export interface Rate {
  remaining: number;
  limit?: number;
  resetAt?: string | null;
}
export interface RepoInfo {
  nameWithOwner: string;
  url?: string;
  host: string;
  owner: string;
  repo: string;
  permission?: string;
  canWrite: boolean;
  isAdmin: boolean;
  defaultBranch?: string;
}
export interface Workflow {
  id: number;
  name: string;
  path: string;
  file: string;
  state: string;
  dynamic: boolean;
  url?: string;
}
export interface Run {
  id: number;
  number: number;
  title: string;
  workflow: string;
  event: string;
  status: string | null;
  conclusion: string | null;
  branch?: string;
  sha?: string;
  actor?: string;
  triggeringActor?: string;
  headRepository?: string;
  fromFork?: boolean;
  pullRequests?: { number: number }[];
  createdAt?: string | null;
  startedAt?: string | null;
  updatedAt?: string | null;
  url: string;
}
export interface DispatchField {
  name: string;
  type: string;
  description?: string;
  required?: boolean;
  default?: string;
  options?: string[];
}
export interface DispatchForm {
  ok?: boolean;
  error?: string;
  available?: boolean;
  reason?: string;
  ref?: string;
  events?: string[];
  fields: AM.DispatchField[];
  environments?: string[];
  schedule?: { cron: string; timezone?: string }[];
}
export interface WorkflowFile {
  ok?: boolean;
  text?: string;
  error?: string;
  path?: string;
  ref?: string;
}
export interface RunsAnswer {
  ok?: boolean;
  total: number;
  runs: Run[];
  text?: string;
  notice?: string;
  remotes?: Remote[];
  rate?: Rate;
}

export interface Entry<T> {
  data: T | null;
  error: string | null;
  errorCode: string | null;
  loading: boolean;
  loadedAt: number;
  request: number;
}

export type Page =
  { kind: 'runs'; workflowId: number | null; pageNo?: number } | { kind: 'run'; runId: number; attempt: number | null; tab: string } | { kind: 'job'; runId: number; jobId: number; attempt: number | null } | { kind: 'file'; path: string; ref: string } | { kind: 'caches' | 'runners' | 'pending' | 'deployments' };

export interface Notice {
  kind: 'ok' | 'error' | 'busy';
  text: string;
}

export interface RepoData {
  remote: string | null;
  remotes: Remote[];
  repo: RepoInfo | null;
  workflows: Entry<{ workflows: Workflow[]; lockfile: boolean }>;
  page: Page;
  stack: Page[];
  query: string;
  pageNo: number;
  runs: Map<string, Entry<RunsAnswer>>;
  dispatch: Map<string, Entry<DispatchForm>>;
  files: Map<string, Entry<WorkflowFile>>;
  /** Pages other components own (run, job, manage): their entries by key. */
  extra: Map<string, unknown>;
  rate: Rate | null;
  sideAll: boolean;
}

export interface TabState {
  repositories: Repository[] | null;
  selectedRepo: string | null;
  repos: Map<string, RepoData>;
  notice: Notice | null;
  noticeAt?: number;
  dialogOpen: boolean;
  sideOpen: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}
