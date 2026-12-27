// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the Pull Requests view (pull-requests.ts and its parts): gh's runs, GitHub's answers and what the
// view gets.

import type { CliLocation } from './locate-cli';

/** An error result, in words the view can show as they are. */
export interface ErrorResult {
  ok?: false;
  error: string;
  code: string;
}

/** Which gh ran: its path and where it came from (locateGh). */
export type GhLocation = CliLocation;

export interface GhRunOptions {
  input?: string | null;
  timeoutMs?: number;
  binary?: boolean;
  env?: Record<string, string>;
}

/** What a gh run gives back whatever the exit code; stdout is a Buffer with `binary`. */
export interface GhResult<Out extends string | Buffer = string> {
  stdout: Out;
  stderr: string;
  code: number | null;
  gh?: GhLocation | null;
}

/** The runner of gh commands (defaultRunGh, or a test's fake gh through init()). */
export interface RunGh {
  (args: string[], opts?: GhRunOptions & { binary?: false }): Promise<GhResult>;
  (args: string[], opts: GhRunOptions & { binary: true }): Promise<GhResult<Buffer>>;
  (args: string[], opts?: GhRunOptions): Promise<GhResult<string | Buffer>>;
}

/** What ghFailure reads of a gh run (a GraphQL error is wrapped into one). */
export interface GhFailureInput {
  stdout?: string | Buffer;
  stderr?: string;
  code: number | null;
  gh?: GhLocation | null;
}

export interface Logger {
  info(...args: unknown[]): void;
  error(...args: unknown[]): void;
}

export interface GitRemoteEntry {
  name: string;
  url: string | null;
  pushUrl?: string | null;
}

/** What this module uses of ./git, which is not converted yet. */
export interface GitApi {
  remoteList(dir: string): Promise<GitRemoteEntry[]>;
  configListIncludes(dir: string): Promise<{ key: string; value: string }[]> | { key: string; value: string }[];
}

export interface InitContext {
  log?: Logger;
  git?: GitApi | null;
  runGh?: RunGh;
  findBinary?: (name: string) => string | null;
}

export interface ParsedRemote {
  host: string;
  owner: string;
  repo: string;
}

export interface RemoteSummary {
  name: string;
  host: string;
  slug: string;
}

/** The repository a view talks to, with the GitHub remotes it could have used. */
export interface RepoTarget extends ParsedRemote {
  remote: string;
  remotes: RemoteSummary[];
}

export interface TargetSummary {
  remote: string;
  remotes: RemoteSummary[];
}

/** { target } or { failure }: what targetFor gives back. */
export type TargetResult =
  | { target: RepoTarget; failure?: undefined }
  | { failure: ErrorResult; target?: undefined };

/** The GraphQL `data` of an answer; callers name the shape they asked for. */
export type GqlData = { [key: string]: unknown };

export type GraphqlResult<T = GqlData> = { ok: true; data: T } | ErrorResult;

/** A GraphQL connection as GitHub answers it. */
export interface GqlConnection<T> {
  totalCount?: number;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null } | null;
  nodes?: (T | null)[] | null;
}

export interface PullRequestNode {
  id?: string | null;
  number: number;
  title?: string | null;
  url?: string | null;
  state?: string;
  isDraft?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  closedAt?: string | null;
  mergedAt?: string | null;
  author?: { login?: string | null; avatarUrl?: string | null } | null;
  headRefName?: string | null;
  headRefOid?: string | null;
  baseRefName?: string | null;
  isCrossRepository?: boolean | null;
  additions?: number | null;
  deletions?: number | null;
  changedFiles?: number | null;
  mergeable?: string | null;
  reviewDecision?: string | null;
  viewerDidAuthor?: boolean | null;
  viewerCanUpdate?: boolean | null;
  viewerCanReopen?: boolean | null;
  commits?: { nodes?: ({ commit?: { statusCheckRollup?: { state?: string | null } | null } | null } | null)[] | null } | null;
}

export interface NormalizedPullRequest {
  id: string;
  number: number;
  title: string;
  url: string;
  state: string | undefined;
  isDraft: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  closedAt: string | null;
  mergedAt: string | null;
  author: string;
  authorAvatar: string | null;
  head: string;
  headOid: string;
  base: string;
  crossRepository: boolean;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: string;
  reviewDecision: string | null;
  checks: string | null;
  viewerDidAuthor: boolean;
  viewerCanUpdate: boolean;
  viewerCanReopen: boolean;
}

/** The repository node of the list query. */
export interface RepositoryNode {
  nameWithOwner?: string | null;
  url?: string | null;
  viewerPermission?: string | null;
  mergeCommitAllowed?: boolean | null;
  squashMergeAllowed?: boolean | null;
  rebaseMergeAllowed?: boolean | null;
  viewerDefaultMergeMethod?: string | null;
  deleteBranchOnMerge?: boolean | null;
  pullRequests?: GqlConnection<PullRequestNode> | null;
}

export interface RepositoryInfo {
  nameWithOwner: string;
  url: string;
  permission: string | null;
  canWrite: boolean;
  mergeMethods: string[];
  defaultMethod: string | null;
  deleteBranchOnMerge: boolean;
}

/** One changed file of a pull request, in History's shape. */
export interface PullRequestFile {
  path: string;
  oldPath: string | null;
  status: string;
  insertions: number;
  deletions: number;
  patch: string | null;
  tooLarge: boolean;
}

/** The parameters of an action; every field is checked by actionArgs. */
export interface ActionParams {
  remote?: string | null;
  number?: unknown;
  action?: unknown;
  method?: unknown;
  deleteBranch?: unknown;
  headOid?: unknown;
}

export type ActionArgs = { args: string[]; error?: undefined } | { error: string; args?: undefined };
