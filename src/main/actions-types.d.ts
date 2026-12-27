// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git tab's Actions view reads of GitHub (actions.ts and the actions-* modules): the answers of gh and of
// GraphQL, and the results they become.

import type { DispatchField } from '../../shared/src/actions-model';
import type { RepoTarget } from './pull-requests';

/** A failure as the Actions view shows it: words for the user and a code. */
export interface Failed {
  ok?: false;
  error: string;
  code?: string;
  resetAt?: number | null;
  pending?: boolean;
}
export type Good<T> = { ok: true; error?: undefined; code?: undefined } & T;

export type Rec = Record<string, unknown>;

export interface WorkflowJobDef {
  name?: unknown;
  needs?: unknown;
  strategy?: unknown;
  uses?: unknown;
  environment?: string | { name?: unknown } | null;
}
export interface ParsedWorkflow {
  name: string;
  runName: string;
  events: string[];
  dispatch: DispatchField[] | null;
  schedule: { cron: string; timezone: string }[];
  jobs: { key: string; name: string; needs: string[]; matrix: boolean; uses: string | null; environment: string }[];
}

export type Target = RepoTarget;
export type GqlAnswer<T> = { ok: true; data: T } | Failed;

export interface Rate {
  limit: number;
  remaining: number;
  resetAt: number | null;
}
export interface HttpAnswer {
  status: number;
  headers: Record<string, string>;
  body: string;
}
export interface GhOpts {
  accept?: string | null;
  timeoutMs?: number;
}
export interface Cached {
  etag: string;
  body: string;
}
export interface Pages<T> {
  items: T[];
  total: number;
  truncated: boolean;
}

export interface GhUser {
  login?: string;
  avatar_url?: string;
}
export interface GhWorkflow {
  id: number;
  name?: string;
  path?: string;
  state?: string;
  html_url?: string;
  badge_url?: string;
  created_at?: string;
  updated_at?: string;
}
export interface GhPullRequest {
  number: number;
  head?: { ref?: string } | null;
  base?: { ref?: string; repo?: { url?: string } | null } | null;
}
export interface GhRun {
  id: number;
  run_number?: number;
  run_attempt?: number;
  display_title?: string;
  name?: string;
  workflow_id?: number;
  path?: string;
  event?: string;
  status?: string | null;
  conclusion?: string | null;
  head_branch?: string;
  head_sha?: string;
  actor?: GhUser | null;
  triggering_actor?: GhUser | null;
  head_repository?: { full_name?: string } | null;
  repository?: { full_name?: string } | null;
  pull_requests?: (GhPullRequest | null)[];
  head_commit?: { id?: string; message?: string; author?: { name?: string } | null } | null;
  created_at?: string;
  run_started_at?: string;
  updated_at?: string;
  html_url?: string;
  check_suite_id?: number;
  check_suite_node_id?: string;
  referenced_workflows?: { path?: string; sha?: string; ref?: string }[];
}
export interface GhStep {
  number: number;
  name?: string;
  status?: string | null;
  conclusion?: string | null;
  started_at?: string;
  completed_at?: string;
}
export interface GhJob {
  id: number;
  name?: string;
  status?: string | null;
  conclusion?: string | null;
  created_at?: string;
  started_at?: string;
  completed_at?: string;
  html_url?: string;
  run_id?: number;
  run_attempt?: number;
  runner_name?: string;
  runner_group_name?: string;
  labels?: unknown;
  workflow_name?: string;
  head_branch?: string;
  head_sha?: string;
  steps?: (GhStep | null)[];
}
export interface GhArtifact {
  id: number;
  name?: string;
  size_in_bytes?: number;
  digest?: string;
  expired?: boolean;
  created_at?: string;
  updated_at?: string;
  expires_at?: string;
}
export interface GhPending {
  environment?: { id?: number; name?: string; html_url?: string } | null;
  wait_timer?: number;
  wait_timer_started_at?: string;
  current_user_can_approve?: boolean;
  reviewers?: ({ type?: string; reviewer?: { login?: string; slug?: string; name?: string } | null } | null)[];
}
export interface GhApproval {
  state?: string;
  user?: GhUser | null;
  comment?: string;
  environments?: ({ name?: string } | null)[];
}
interface GhConcurrencyMember {
  run_id?: number;
  job_id?: number;
  status?: string;
  position?: number;
}
interface GhConcurrencyGroup {
  group_name?: string;
  name?: string;
  group_members?: (GhConcurrencyMember | null)[];
  members?: (GhConcurrencyMember | null)[];
}
export interface GhConcurrency {
  concurrency_groups?: (GhConcurrencyGroup | null)[];
  groups?: (GhConcurrencyGroup | null)[];
}
export interface GhAnnotation {
  path?: string;
  start_line?: number;
  end_line?: number;
  start_column?: number;
  end_column?: number;
  annotation_level?: string;
  title?: string;
  message?: string;
  raw_details?: string;
  blob_href?: string;
}
export interface GhCache {
  id: number;
  key?: string;
  ref?: string;
  version?: string;
  size_in_bytes?: number;
  created_at?: string;
  last_accessed_at?: string;
}
export interface GhRunner {
  id: number;
  name?: string;
  os?: string;
  status?: string;
  busy?: boolean;
  ephemeral?: boolean;
  labels?: ({ name?: string; type?: string } | null)[];
}

export interface GqlRepository {
  nameWithOwner?: string;
  url?: string;
  viewerPermission?: string;
  isArchived?: boolean;
  isFork?: boolean;
  defaultBranchRef?: { name?: string } | null;
}
export interface GqlAnnotation {
  path?: string;
  title?: string;
  message?: string;
  rawDetails?: string;
  annotationLevel?: string;
  location?: { start?: { line?: number; column?: number } | null; end?: { line?: number; column?: number } | null } | null;
}
interface GqlCheckRun {
  databaseId?: number;
  annotations?: { totalCount?: number; nodes?: (GqlAnnotation | null)[] } | null;
}
export interface GqlCheckRuns {
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  nodes?: (GqlCheckRun | null)[];
}
export interface GqlDeployment {
  databaseId?: number;
  environment?: string;
  state?: string;
  task?: string;
  description?: string;
  commitOid?: string;
  createdAt?: string;
  updatedAt?: string;
  ref?: { name?: string } | null;
  creator?: { login?: string } | null;
  latestStatus?: { state?: string; description?: string; logUrl?: string; environmentUrl?: string; createdAt?: string } | null;
}
export interface GqlRefs {
  nodes?: ({ name?: string } | null)[];
}
