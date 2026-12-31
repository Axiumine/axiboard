// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's shapes (project-git-graph-view.js, git-graph-render.js):
// the per-project tab state (gitGraphState), a repository's slice while
// several are shown (gitGraphNewSlice), the rows and their lane layout. What
// window.api answers is checked no further than the fields declared here.
// A leaf: it imports nothing, so that naming a shape of the tab ties no module to another.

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
  title?: string;
  /** The key its color is picked by, when it is not the path. */
  colorKey?: string;
  /** What is checked out, as the project's repository list says it. */
  branch?: string;
  head?: string;
  detached?: boolean;
  [key: string]: unknown;
}

/** The project folder, as getProjectGitInfo reports it: whether it is a Git repository of its own. */
export interface GgProjectFolder {
  path: string;
  git: boolean;
}

/** A branch, remote branch or tag of a repository's refs. */
export interface GgRef {
  name: string;
  hash?: string;
  isHead?: boolean;
  remote?: string;
  annotated?: boolean;
  upstream?: string | null;
  [key: string]: unknown;
}

export interface GgRemoteRef extends GgRef {
  remote: string;
}

export interface GgRefs {
  heads?: GgRef[];
  remotes?: GgRemoteRef[];
  tags?: GgRef[];
  [key: string]: unknown;
}

/** A ref on a commit: its name (what git-graph-service.ts gives a branch or a tag), or an object holding it. */
export type GgRefEntry = string | { name?: string; [key: string]: unknown } | null | undefined;

/** The refs that point at one commit. */
export interface GgCommitRefs {
  heads?: GgRefEntry[];
  remotes?: GgRemoteRef[];
  tags?: GgRefEntry[];
}

export interface GgRemote {
  name: string;
  url?: string;
  remote?: string;
}

/** A row of the table: a commit, a stash or the Uncommitted Changes pseudo-commit. */
export interface GgRow {
  hash: string;
  shortHash?: string;
  /** 'commit', 'stash' or 'uncommitted'. */
  kind?: string;
  parents?: string[];
  subject?: string;
  authorName?: string;
  authorEmail?: string;
  authorDate?: string | undefined;
  commitDate?: string | undefined;
  refs?: GgCommitRefs;
  stashIndex?: number | undefined;
  /** What a stash is asked by when it is not stash@{index}: a Mercurial shelve's name. */
  stashRef?: string;
  repoPath?: string;
  [key: string]: unknown;
}

export interface GgEdge {
  parentHash: string;
  toLane: number;
  viaLane?: number | null;
  style?: string;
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
  stashes: GgStash[];
  uncommitted: GgUncommitted | null;
  stagedCount: number;
  headHash: string | null;
  headBranchName: string | null;
  remotes: GgRemote[];
  repoConfig: RepoConfig | null;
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
  projectFolder?: GgProjectFolder | null | undefined;
  /** git init in the project folder running, or what it failed with. */
  projectFolderBusy?: boolean;
  projectFolderError?: string;
  /** Try again running for a repository that was not read. */
  unreadBusy?: boolean;
  selectedRepo: string | null;
  selectedRepos: string[];
  slices: Map<string, GgSlice>;
  multiHeld: Record<string, number> | null;
  multiLists: { key: string; hasMore: boolean }[] | null;
  request: number;
  detailsRequest: number;
  error: string;
  loading: boolean;
  rows: GgRow[];
  layout: GgLayoutEntry[];
  refs: GgRefs | null;
  remotes: GgRemote[];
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
  detailsData: GgDetailsData | null;
  detailsLoading: boolean;
  detailsJustOpened: boolean;
  fileViewType: string;
  collapsedFolders: Set<string>;
  findOpen: boolean;
  findQuery: string;
  findCaseSensitive: boolean;
  findAlsoOpenDetails: boolean;
  /** Indexes into the loaded rows. */
  findMatches: number[];
  findIndex: number;
  settingsOpen: boolean;
  settingsTab: string;
  progress: GgProgress | null;
  keydownHandler: ((event: KeyboardEvent) => void) | null;
  repoConfig: RepoConfig | null;
  showTags: boolean;
  showStashesPref: boolean;
  showUncommittedChangesPref: boolean;
  includeReflogCommits: boolean;
  trustPromptShownFor: Set<string>;
  globalPrefs: GlobalPrefs | null;
  graphColours: string[] | null;
  initialLoad: number;
  loadMore: number;
  loadMoreAutomatically: boolean;
  repositoryDropdownOrder: string;
  markdownRendering: boolean;
  referenceLabelAlignment: string;
  globalFetchAvatars: boolean;
  autoCenterDetails: boolean;
  avatarCache: Map<string, string | null>;
  avatarPending: Set<string>;
  codeReview: CodeReviewState | null;
  lastViewedFilePath: string | null;
  openFile: GgOpenFile | null;
  keptFileView: GgKeptFileView | null;
  // The primary repository's loaded data (data.ts), also mirrored from its slice.
  rawCommits?: GgRow[];
  stashes?: GgStash[];
  uncommitted?: GgUncommitted | null;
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
  /** The commit asked for is not among the rows. */
  onFocusMissed?: (hash: string) => void;
  /** The Uncommitted Changes panel over the whole History, in place of the table (gitGraphToggleUncommittedMaximized). */
  uncommittedMaximized?: boolean;
  /** The table's scroll when the panel went over it, for when it comes back. */
  scrollBeforeMax?: number | null;
  /** The Uncommitted Changes of this repository open once the History is loaded (gitGraphOpenUncommitted). */
  pendingUncommittedRepo?: string | null;
  compactFolders?: boolean;
  /** Watches the table's height, to fit the inline record under it. */
  detailsResizeObserver?: ResizeObserver | null;
  /** Fields the other legacy files (and this one) add on the fly. */
  [key: string]: unknown;
}

/** What the toolbar reads of a repository's data: the state's, or its slice's. */
export type GgHeadView = Partial<Pick<GgState, 'headBranchName' | 'headHash' | 'rawCommits' | 'refs'>>;

/** The tab body the view paints into (the Git workspace's body). */
export type GgBody = HTMLElement;

/** What the tab's functions act on: the project, its tab's state and the body it is painted into. */
export interface GgCtx {
  project: GgProject;
  state: GgState;
  body: GgBody;
}

export interface GgStash {
  hash: string;
  baseCommitHash?: string;
  date?: string;
  message?: string;
  index?: number;
  branch?: string;
  [key: string]: unknown;
}

export interface GgUncommitted {
  changeCount?: number;
  stagedCount?: number;
  changes?: { status?: string }[];
  [key: string]: unknown;
}

export interface GgFileChange {
  path: string;
  oldPath?: string | null;
  status?: string | null;
  insertions?: number;
  deletions?: number;
  [key: string]: unknown;
}

export interface GgCommitDetail {
  hash: string;
  subject?: string;
  body?: string;
  parents?: string[];
  authorName?: string;
  authorEmail?: string;
  authorDate?: string;
  commitDate?: string;
  committerName?: string;
  shortHash?: string;
  signature?: { status?: string; signer?: string; [key: string]: unknown } | null;
  [key: string]: unknown;
}

/** The open record: its kind and commit may be said to be none. */
export interface GgDetailsData extends Partial<Record<'kind', string | undefined>>, Partial<Record<'commit', GgCommitDetail | undefined>> {
  mode?: string;
  hash?: string;
  fromHash?: string;
  toHash?: string;
  repoPath?: string;
  files?: GgFileChange[];
  error?: string;
  [key: string]: unknown;
}

/** What the file's two sides (or its content) come back as. */
export interface GgFileResult {
  ok?: boolean;
  error?: string;
  content?: string;
  oldContent?: string;
  newContent?: string;
  [key: string]: unknown;
}

/** A file open in a record, or in a window of its own. */
export interface GgOpenFile {
  key: string;
  detailsKey?: string | null;
  kind: string;
  repoPath: string;
  path: string;
  oldPath: string | null;
  status: string | null;
  fromRev: string | null | undefined;
  toRev: string | null | undefined;
  loading: boolean;
  result: GgFileResult | null;
  error: string | null;
}

/** The slot a viewer lives in, with what the panel remembers of it. */
export interface GgFileHost extends HTMLElement {
  ggFileKey?: string;
  ggMounted?: boolean;
}

/** The viewer of a file taken out of the panel while it is drawn again. */
export interface GgKeptFileView {
  host: GgFileHost;
  key: string;
  scrolls: [HTMLElement, number, number][];
}

/** A running network action (fetch, push, pull): its text and the folder it runs in. */
export interface GgProgress {
  actionId: string;
  text?: string | undefined;
  folderPath?: string;
}

export interface RepositoryConfigView {
  customDisplayName?: string | null;
  perRemoteVisibility?: Record<string, boolean>;
  issueLinking?: { regex?: string; url?: string } | null;
  pullRequestProvider?: { name?: string; kind?: string } | null;
  onLoadShowSpecificBranches?: string[];
  commitsOrder?: string;
  fetchAvatars?: boolean | null;
  [key: string]: unknown;
}

export interface GlobalPrefsView {
  dateFormat?: string;
  dateType?: string;
  graphStyle?: string;
  graphUncommittedChangesStyle?: string;
  graphColours?: string[];
  columnVisibility?: { date?: boolean; author?: boolean; commit?: boolean };
  referenceLabelAlignment?: string;
  commitDetailsView?: { location?: string; autoCenter?: boolean };
  fileViewType?: string;
  initialLoad?: number;
  loadMore?: number;
  repositoryDropdownOrder?: string;
  [key: string]: unknown;
}

/** A repository's config as the desktop keeps it (the fields settings.ts reads). */
export interface RepoConfig extends RepositoryConfigView {
  trustedExternalConfig?: boolean;
  branchDropdownSelection?: string[];
  showRemoteBranches?: boolean;
  columnWidths?: Record<string, number>;
  showTags?: boolean;
  showStashes?: boolean;
  showUncommittedChanges?: boolean;
  onLoadShowCheckedOutBranch?: boolean;
  codeReview?: Record<string, ({ reviewedPaths?: string[] } & Partial<Record<'startedAt', number | undefined>>) | undefined>;
  muteMergeCommits?: boolean;
  muteNonAncestors?: boolean;
  onlyFollowFirstParent?: boolean;
  includeCommitsMentionedByReflogs?: boolean;
}

/** The app-wide preferences as the desktop keeps them. */
export interface GlobalPrefs extends GlobalPrefsView {
  dateType?: string;
  columnVisibility?: { date?: boolean; author?: boolean; commit?: boolean };
  combineLocalAndRemoteBranchLabels?: boolean;
  markdownRendering?: boolean;
  compactFolders?: boolean;
  loadMoreAutomatically?: boolean;
  fetchAvatars?: boolean;
  dialogDefaults?: unknown;
  contextMenuActionsVisibility?: unknown;
  customBranchGlobPatterns?: unknown;
  customPullRequestProviders?: unknown;
  customEmojiShortcodeMappings?: unknown;
}

export interface CodeReviewState {
  key: string;
  reviewedPaths: Set<string>;
  startedAt: number | undefined;
}

/** A repository's answer from window.api: loosely typed, every field optional. */
export interface GgApiResult {
  ok?: boolean;
  error?: string;
  commits?: GgRow[];
  refs?: GgRefs;
  stashes?: GgStash[];
  uncommitted?: GgUncommitted | null;
  hasMore?: boolean;
  remotes?: GgRemote[];
  config?: RepoConfig;
  preferences?: GlobalPrefs;
  /** The record of one commit, and the files of it or of a comparison. */
  commit?: GgCommitDetail;
  files?: GgFileChange[];
  /** An author's avatar. */
  url?: string;
  repositories?: GgRepo[];
  projectFolder?: GgProjectFolder | null;
  [key: string]: unknown;
}

/** Either place the data of a repository lives: the state itself, or its slice. */
export type GgView = GgState | GgSlice;

/** What gitGraphSaveUiPrefs remembers of a project's tab. */
export interface GgUiPrefs {
  selectedRepo?: string | null;
  selectedRepos?: unknown;
  columns?: Record<string, boolean>;
  columnWidths?: Record<string, number>;
  branchSelection?: string | string[];
  tagSelection?: string | string[];
  refSort?: string;
  showRemoteBranches?: boolean;
  order?: string;
  findOpen?: boolean;
}

export interface GgPillOptions {
  combineLocalAndRemote?: boolean;
  headBranchName?: string | null | undefined;
}
