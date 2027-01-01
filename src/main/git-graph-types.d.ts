// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the Git Graph service (git-graph-service.ts and its parts).

import type { GraphUncommitted, UncommittedGit } from './git-graph-uncommitted';

export type Dict = Record<string, unknown>;
export type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type Validator = (value: unknown) => boolean;

export interface GraphLogger {
  info?: (...args: unknown[]) => void;
}

export type SendFn = (channel: string, ...args: unknown[]) => void;

/** The settings store (db.js getSetting/setSetting). */
export interface GraphDb {
  getSetting: (key: string) => unknown;
  setSetting(key: string, value: unknown): unknown;
}

export interface GraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  commitDate: string;
  subject: string;
  isHead?: boolean;
  refs?: { heads: string[]; remotes: Array<{ remote: string; name: string }>; tags: string[] };
  kind?: 'stash' | 'uncommitted';
  stashIndex?: number | null;
}

export interface GraphStash {
  hash: string;
  index: number | null;
  branch: string | null;
  message: string;
  date: string;
  baseCommitHash: string | null;
}

export interface GraphRefs {
  heads: Array<{ name: string; hash: string; isHead?: boolean; upstream?: string | null }>;
  remotes: Array<{ remote: string; name: string; hash: string }>;
  tags: Array<{ name: string; hash: string; annotated?: boolean }>;
}

export interface GraphRemote {
  name: string;
  url: string | null;
  pushUrl: string | null;
}

/** The part of git.js this module shells out through. */
export interface GraphGit extends UncommittedGit {
  logWithParents(dir: string, opts: { revspec: string[]; order: string; skip: number; limit: number; useMailmap?: boolean }): Promise<GraphCommit[]>;
  forEachRef(dir: string): Promise<GraphRefs>;
  stashList(dir: string): Promise<GraphStash[]>;
  blobAtRevision(dir: string, rev: string, relPath: string): Promise<string>;
  rootCommitHashes(dir: string): Promise<string[]>;
  userDetails(dir: string): Promise<unknown>;
  remoteList(dir: string): Promise<GraphRemote[]>;
  gitCommonDir(dir: string): Promise<string>;
}

export interface GraphActionEntry {
  run?: (dir: string, params: Dict, opts: { signal: AbortSignal; onProgress: (text: string) => void }) => unknown;
}

/** The part of git-actions.js this module uses. */
export interface GraphGitActions {
  ACTIONS?: Record<string, GraphActionEntry | undefined>;
  assertSafePositionalArg?: (value: unknown, kind?: string) => string;
}

export interface GraphAvatars {
  getAvatarUrl(email: string, opts: { originUrl: string | null; repoConfig: GraphRepoConfig }): Promise<string | null>;
}

export interface GraphServiceInitContext {
  db?: GraphDb | null;
  log?: GraphLogger | null;
  send?: SendFn;
  git?: GraphGit | null;
  gitActions?: GraphGitActions | null;
  avatars?: GraphAvatars | null;
  actionTimeoutMs?: number;
  networkActionTimeoutMs?: number;
  commitActionTimeoutMs?: number;
  repoWatchPollMs?: number;
  repoWatchDebounceMs?: number;
  repoWatchIdleSweepMs?: number;
  repoWatchStatusDebounceMs?: number;
  repoWatchStatusBeatMs?: number;
  repoWatchIdleMaxMs?: number;
}

export interface GraphIssueLinking {
  regex?: string;
  url?: string;
  useGlobally?: boolean;
}

export interface GraphRepoConfig {
  showRemoteBranches: boolean;
  showRemoteHeads: boolean;
  showStashes: boolean;
  showTags: boolean;
  showCommitsOnlyReferencedByTags: boolean;
  showUncommittedChanges: boolean;
  showUntrackedFiles: boolean;
  includeCommitsMentionedByReflogs: boolean;
  onlyFollowFirstParent: boolean;
  muteMergeCommits: boolean;
  muteNonAncestors: boolean;
  commitsOrder: 'date' | 'author-date' | 'topo';
  useMailmap: boolean;
  signCommits: boolean;
  signTags: boolean;
  onLoadScrollToHead: boolean;
  onLoadShowCheckedOutBranch: boolean;
  onLoadShowSpecificBranches: string[];
  customDisplayName: string | null;
  perRemoteVisibility: Record<string, boolean>;
  issueLinking: GraphIssueLinking | null;
  pullRequestProvider: Dict | null;
  branchDropdownSelection: 'all' | string[];
  columnWidths: Record<string, number>;
  commitDetailsPanelHeight: number | null;
  fetchAvatars: boolean | null;
  fetchAndPrune: boolean;
  fetchAndPruneTags: boolean;
  showSignatureStatus: boolean;
  fileEncoding: string;
  rootCommitHashes: string[];
  trustedExternalConfig: boolean;
  trustedExternalConfigHash: string | null;
  codeReview: Dict;
  avatarsSelfHostedGitLabHost: string | null;
}

export interface GraphGlobalPrefs {
  dateFormat: string;
  dateType: string;
  graphStyle: string;
  graphColours: string[];
  columnVisibility: { date: boolean; author: boolean; commit: boolean };
  referenceLabelAlignment: string;
  combineLocalAndRemoteBranchLabels: boolean;
  fetchAvatars: boolean;
  contextMenuActionsVisibility: Dict;
  repositoryDropdownOrder: string;
  markdownRendering: boolean;
  enhancedAccessibility: boolean;
  graphUncommittedChangesStyle: string;
  commitDetailsView: { location: string; autoCenter: boolean };
  fileViewType: string;
  compactFolders: boolean;
  dialogDefaults: Dict;
  customBranchGlobPatterns: string[];
  customPullRequestProviders: Array<{ name: string; templateUrl: string }>;
  customEmojiShortcodeMappings: Dict;
  initialLoad: number;
  loadMore: number;
  loadMoreAutomatically: boolean;
}

/** Options of getProjectGitGraph, as the renderer sends them. */
export interface GraphOptions {
  limit?: number | string;
  skip?: number | string;
  order?: string;
  branches?: string[] | null;
  tags?: string[] | null;
  showRemote?: boolean;
  showTags?: boolean;
  showStashes?: boolean;
  showUncommittedChanges?: boolean;
  includeReflogCommits?: boolean;
  firstParentOnly?: boolean;
  refsUnchanged?: boolean;
}

export interface InterleaveOptions {
  stashes?: GraphStash[];
  uncommitted?: GraphUncommitted | null;
  headHash?: string | null;
}
