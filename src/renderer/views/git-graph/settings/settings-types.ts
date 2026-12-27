// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes settings.ts works on: the project, a repository and the fields of the tab's state it reads and writes.
import type { CodeReviewState, GgRemote, GlobalPrefs, RepoConfig } from '../types';

/** The project a tab belongs to (what the view passes on). */
export interface GgProject {
  id?: unknown;
  [key: string]: unknown;
}
export interface GgRepo {
  path: string;
  [key: string]: unknown;
}

/** What a History of several repositories keeps for each repository shown. */
export interface RepoSlice {
  repoConfig?: RepoConfig | null;
  branchSelection?: unknown;
  showTags?: boolean;
  showStashesPref?: boolean;
  showUncommittedChangesPref?: boolean;
  includeReflogCommits?: boolean;
  [key: string]: unknown;
}

export type ReviewDetails = Partial<Record<'mode' | 'kind' | 'hash' | 'fromHash' | 'toHash', string | undefined>>;

/** The tab's working state (the fields this file reads and writes). */
export interface SettingsState {
  repositories?: GgRepo[] | null;
  selectedRepo?: string | null;
  repoConfig?: RepoConfig | null;
  remotes?: GgRemote[];
  globalPrefs?: GlobalPrefs | null;
  headBranchName?: string | null;
  rawCommits?: { subject?: string }[];
  settingsTab?: string;
  avatarCache?: Map<unknown, unknown>;
  branchSelection?: unknown;
  showRemoteBranches?: boolean;
  order?: string;
  firstParentOnly?: boolean;
  muteMergeCommits?: boolean;
  muteNonAncestors?: boolean;
  columnWidths?: unknown;
  includeReflogCommits?: boolean;
  showTags?: boolean;
  showStashesPref?: boolean;
  showUncommittedChangesPref?: boolean;
  slices?: Map<string, RepoSlice>;
  trustPromptShownFor?: Set<string>;
  detailsData?: ReviewDetails | null;
  codeReview?: CodeReviewState | null;
  [key: string]: unknown;
}

export interface RepositoryActions {
  displayName(value: string): void;
  addRemote(): void;
  editRemote(name: string): void;
  deleteRemote(name: string): void;
  fetchRemote(name: string): void;
  remoteVisible(name: string, checked: boolean): void;
  userDetails(): void;
  issueLinking(): void;
  pullRequestConfig(): void;
  exportConfig(): void;
  clearAvatars(): void;
  /** A toggle that is only persisted. */
  displayToggle(key: string, checked: boolean): void;
  /** A toggle that also drives the next commit-graph query. */
  reloadToggle(repoConfigKey: string, stateKey: string, checked: boolean): void;
  muteMergeCommits(checked: boolean): void;
  muteNonAncestors(checked: boolean): void;
  order(value: string): void;
  onLoadSpecific(value: string): void;
  fetchAvatars(value: string): void;
}

export interface GlobalActions {
  /** Persists a patch of the global preferences, then repaints. */
  patch(partial: Record<string, unknown>): Promise<unknown>;
  colours(value: string): void;
  column(name: 'date' | 'author' | 'commit', checked: boolean): void;
  commitDetails(field: 'location' | 'autoCenter', value: string | boolean): void;
  /** A number of at least 1; `fallback` when the text is not one. */
  count(key: string, value: string, fallback: number): void;
  clearAvatars(): void;
  /** The Advanced JSON: a parse error is kept under the textarea (its first message), a good one is saved. */
  saveAdvanced(drawer: Element, text: string): void;
}

/** The drawer's actions that open a dialog or act once (the others are switches and fields). */
export type DialogActions = Pick<RepositoryActions, 'displayName' | 'addRemote' | 'editRemote' | 'deleteRemote' | 'fetchRemote' | 'remoteVisible' | 'userDetails' | 'issueLinking' | 'pullRequestConfig' | 'exportConfig' | 'clearAvatars'>;
