// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's shapes (project-git-graph-view.js, git-graph-render.js):
// the per-project tab state (gitGraphState), a repository's slice while
// several are shown (gitGraphNewSlice), the rows and their lane layout. The
// data from window.api and the settings drawer (git-graph-settings.js, still
// legacy) are loosely typed: those files read and write the same object.

/** A project as the Git tab gets it (projects-view.js). */
export interface GgProject {
  id: string;
  name?: string;
  path?: string;
  folders?: { path: string; [key: string]: unknown }[];
  [key: string]: unknown;
}

/** One repository of the project (getProjectGitInfo's repositories). */
export interface GgRepo {
  path: string;
  git?: boolean;
  /** What its tab says, when not its folder's name: "project" for the project folder. */
  label?: string;
  /** The project folder itself, a repository of its own: always the first tab. */
  project?: boolean;
  /** Why the desktop could not read it. */
  error?: string;
  [key: string]: unknown;
}

/** The project folder, as getProjectGitInfo reports it: whether it is a Git repository of its own. */
export interface GgProjectFolder {
  path: string;
  git: boolean;
}

/** A branch or remote branch of the refs (tags may also be plain name strings). */
export interface GgRef {
  name: string;
  hash?: string;
  isHead?: boolean;
  remote?: string;
  annotated?: boolean;
  [key: string]: unknown;
}

export interface GgRefs {
  heads?: GgRef[];
  remotes?: GgRef[];
  tags?: unknown[];
  [key: string]: unknown;
}

/** A row of the table: a commit, a stash or the Uncommitted Changes pseudo-commit. */
export interface GgRow {
  hash: string;
  shortHash?: string;
  kind?: 'commit' | 'stash' | 'uncommitted' | string;
  parents?: string[];
  subject?: string;
  authorName?: string;
  authorEmail?: string;
  authorDate?: string;
  commitDate?: string;
  refs?: GgRefs;
  stashIndex?: number;
  repoPath?: string;
  [key: string]: unknown;
}

export interface GgEdge {
  [key: string]: unknown;
}

/** One row's place in the graph (computeGitGraphLayout). */
export interface GgLayoutEntry {
  lane: number;
  colorIndex: number;
  edges: GgEdge[];
  [key: string]: unknown;
}

/** One repository's own data while the History shows several (gitGraphNewSlice). */
export interface GgSlice {
  path: string;
  tag: string | null;
  rawCommits: GgRow[];
  refs: GgRefs | null;
  stashes: unknown[];
  uncommitted: unknown;
  stagedCount: number;
  headHash: string | null;
  headBranchName: string | null;
  remotes: unknown[];
  repoConfig: Record<string, unknown> | null;
  configLoaded: boolean;
  branchSelection: string | string[];
  tagSelection: string | string[];
  showTags: boolean;
  showStashesPref: boolean;
  showUncommittedChangesPref: boolean;
  includeReflogCommits: boolean;
  hasMore: boolean;
  error: string;
  request: number;
  [key: string]: unknown;
}

/** The tab state of one project (gitGraphState). Other legacy files (settings, dialogs) read and write it too. */
export interface GgState {
  repositories: GgRepo[] | null;
  /** The project folder; not a repository yet: the toolbar offers git init there. */
  projectFolder?: GgProjectFolder | null;
  /** git init in the project folder running, or what it failed with. */
  projectFolderBusy?: boolean;
  projectFolderError?: string;
  /** Try again running for a repository that was not read. */
  unreadBusy?: boolean;
  selectedRepo: string | null;
  selectedRepos: string[];
  slices: Map<string, GgSlice>;
  multiHeld: unknown;
  multiLists: unknown;
  request: number;
  detailsRequest: number;
  error: string;
  loading: boolean;
  rows: GgRow[];
  layout: GgLayoutEntry[];
  refs: GgRefs | null;
  remotes: unknown[];
  skip: number;
  hasMore: boolean;
  loadingMore: boolean;
  stagedCount: number;
  stale: boolean;
  branchSelection: string | string[];
  tagSelection: string | string[];
  refSort: string;
  showRemoteBranches: boolean;
  order: string;
  firstParentOnly: boolean;
  columns: Record<string, boolean>;
  columnWidths: Record<string, number>;
  muteMergeCommits: boolean;
  muteNonAncestors: boolean;
  dateFormat: string;
  dateType: string;
  graphStyle: string;
  uncommittedChangesStyle: string;
  combineLocalAndRemote: boolean;
  selectedHash: string | null;
  compareHash: string | null;
  checkedHashes: Set<string>;
  selecting: boolean;
  detailsLocation: string;
  detailsData: Record<string, unknown> | null;
  detailsLoading: boolean;
  detailsJustOpened: boolean;
  fileViewType: string;
  collapsedFolders: Set<string>;
  findOpen: boolean;
  findQuery: string;
  findCaseSensitive: boolean;
  findAlsoOpenDetails: boolean;
  findMatches: string[];
  findIndex: number;
  settingsOpen: boolean;
  settingsTab: string;
  progress: unknown;
  keydownHandler: ((event: KeyboardEvent) => void) | null;
  repoConfig: Record<string, unknown> | null;
  showTags: boolean;
  showStashesPref: boolean;
  showUncommittedChangesPref: boolean;
  includeReflogCommits: boolean;
  trustPromptShownFor: Set<string>;
  globalPrefs: Record<string, unknown> | null;
  graphColours: string[] | null;
  initialLoad: number;
  loadMore: number;
  loadMoreAutomatically: boolean;
  repositoryDropdownOrder: string;
  markdownRendering: boolean;
  referenceLabelAlignment: string;
  globalFetchAvatars: boolean;
  autoCenterDetails: boolean;
  avatarCache: Map<string, unknown>;
  avatarPending: Set<string>;
  codeReview: unknown;
  lastViewedFilePath: string | null;
  openFile: Record<string, unknown> | null;
  keptFileView: unknown;
  // The primary repository's loaded data (data.ts), also mirrored from its slice.
  rawCommits?: GgRow[];
  stashes?: unknown[];
  uncommitted?: unknown;
  headHash?: string | null;
  headBranchName?: string | null;
  /** hash -> the commits that name it as a parent (gitGraphComputeChildren). */
  childrenByHash?: Map<string, { hash: string; parents: string[] }[]>;
  /** What the shown repositories were when the History was loaded (gitGraphSelectionKey). */
  loadedKey?: string;
  /** A commit asked for from elsewhere (gitGraphFocusPending). */
  pendingFocusHash?: string | null;
  pendingFocusRepo?: string | null;
  focusTries?: number;
  /** The Uncommitted Changes panel over the whole History, in place of the table (gitGraphToggleUncommittedMaximized). */
  uncommittedMaximized?: boolean;
  /** The table's scroll when the panel went over it, for when it comes back. */
  scrollBeforeMax?: number | null;
  /** The Uncommitted Changes of this repository open once the History is loaded (gitGraphOpenUncommitted). */
  pendingUncommittedRepo?: string | null;
  /** Fields the other legacy files (and this one) add on the fly. */
  [key: string]: unknown;
}

/** The tab body the view paints into (the Git workspace's body). */
export type GgBody = HTMLElement;
