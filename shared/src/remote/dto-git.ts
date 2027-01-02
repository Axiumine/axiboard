// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git, worktree and env-file answers of the desktop (remote-git*.js,
// remote-worktrees.js, remote-api.js): JSON, as call() sends it, so undefined
// comes as null. Moved from the phone app's models; types only.

import type { RepoConfig } from '../git-graph-options';

// --- Git tab: status, info, diffs ---

/** One changed file, from the porcelain status (git.js parsePorcelain). */
export type Change = {
  path: string;
  oldPath?: string | null;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';
  /** The two letters of `git status --porcelain=v1`, and each of them: the index's and the working tree's. */
  code?: string;
  indexStatus?: string;
  worktreeStatus?: string;
  staged: boolean;
};

export type Commit = { hash: string; shortHash: string; author: string; date: string; subject: string };

/** A repository of a project (get-project-git-info): an attached folder, or the project folder itself. */
export type Repository = {
  path: string;
  mode: 'in-place' | 'worktree';
  git: boolean;
  /** The project folder, a Git repository of its own: listed first (newer desktops only). */
  project?: boolean;
  /** What its tab says when not its folder's name: "project" for the project folder. */
  label?: string;
  branch?: string;
  detached?: boolean;
  head?: string;
  dirty?: boolean;
  ahead?: number | null;
  behind?: number | null;
  operation?: string | null;
  changes?: Change[];
  /** Too many untracked files to list: each untracked folder is one entry, its path ending in "/" (newer desktops only). */
  untrackedFolded?: boolean;
  stats?: { insertions: number; deletions: number };
  commits?: Commit[];
  /** Why the desktop could not read this repository; every other field of its git state is then empty (newer desktops only). */
  error?: string;
};

/** What get-project-git-info answers; projectFolder: whether the project folder is a Git repository of its own. */
export type GitInfo = { ok?: boolean; repositories?: Repository[]; projectFolder?: { path: string; git: boolean }; error?: string };

/** A folder's git state, as get-project-git-status reports it. */
export type FolderGit = { git: boolean; branch?: string; dirty?: boolean };

/** What get-project-git-status answers: each attached folder's git state, by path. */
export type ProjectGitStatus = { byPath?: Record<string, FolderGit> };

/** What get-project-git-diff answers for one side (unstaged or staged) of a file. */
export type SideDiff = { ok?: boolean; diff?: string; truncated?: boolean; diffId?: string; error?: string };

/** A file the computer could not move to the Trash, and why. */
export type DiscardFailure = { path: string; error: string };

/**
 * What discard-project-git-files answers. `left` (newer desktops): the new folders, shown as one entry each because
 * there are too many new files to list, that a Discard leaves as they are. An older phone that asks for one gets the
 * rest discarded and ignores `left`.
 */
export type DiscardResult = { ok?: boolean; error?: string; failed?: DiscardFailure[]; left?: string[] };

/**
 * What ignore-project-git-paths answers. `code` 'FOLDER' (newer desktops):
 * nothing was written, as `folders` are folders shown as one entry each; ask,
 * then call again with their paths as the last parameter.
 */
export type IgnoreResult = { ok?: boolean; error?: string; code?: 'FOLDER'; folders?: { path: string; files: number | null }[] };

/** What read-project-git-edit-file answers. */
export type ReadEditFileResult = { ok?: boolean; error?: string; content?: string; base?: string; version?: string };

/** What save-project-git-edit-file answers (`code` is 'CHANGED' when the file changed since it was read). */
export type SaveEditFileResult = { ok?: boolean; code?: string; error?: string; version?: string };

// --- Git Graph ---

export type Refs = { heads: string[]; remotes: { remote: string; name: string }[]; tags: string[] };

export type GraphCommit = {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  commitDate: string;
  subject: string;
  refs?: Refs;
  isHead?: boolean;
};
export type Stash = {
  hash: string;
  index: number | null;
  branch?: string | null;
  message: string;
  date: string;
  baseCommitHash: string | null;
  /** What a stash is asked by when it is not stash@{index}: a Mercurial shelve's name. */
  ref?: string;
};
export type Uncommitted = { changeCount: number };

/** What get-project-vcs answers: which of the Git and Mercurial screens a project has. */
export type ProjectVcs = { ok?: boolean; git?: boolean; hg?: boolean; error?: string };

/** What get-project-git-graph answers for a folder. */
export type GraphData = {
  ok?: boolean;
  error?: string;
  hasMore: boolean;
  commits: GraphCommit[];
  stashes: Stash[];
  uncommitted: Uncommitted | null;
  /** Every branch, those of the remotes and the tags (left out where the settings hide them). */
  refs: { heads: { name: string; hash: string; isHead: boolean; upstream: string | null }[]; remotes?: { remote: string; name: string }[]; tags?: { name: string; annotated?: boolean }[] } | null;
};

/** One changed file of a step, as get-git-graph-compare-detail sends it. */
export type FileChange = { path: string; oldPath: string | null; status: Change['status']; insertions: number; deletions: number };

export type CommitInfo = {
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
  body: string;
};

/** What get-git-graph-commit-detail (and get-git-graph-compare-detail) answers. */
export type CommitDetail = { ok?: boolean; error?: string; commit?: CommitInfo; files?: FileChange[] };

/** What get-git-graph-file-diff-between answers: the two versions of the file. */
export type FileDiffBetween = { oldContent?: string; newContent?: string; error?: string };

/** What get-git-graph-remotes answers. */
export type GitRemotes = { remotes?: { name: string; url?: string }[] };

/** What run-git-graph-action answers; `command` is what rebaseInteractive gives to type, running nothing. */
export type GitGraphActionResult = { ok?: boolean; error?: string; command?: string };
/** commit-project-git-staged: the new commit, and the branch it is on (null when detached). */
export type CommitStagedResult = GitGraphActionResult & { hash?: string; branch?: string | null };
/** pull-project-git-branch: the branch pulled and its upstream ("origin/main"). */
export type PullBranchResult = GitGraphActionResult & { branch?: string; upstream?: string };

// --- File timeline ---

/** One commit of get-file-timeline. */
export type TimelineEntry = {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  date: number;
  subject: string;
  status: string;
  path: string | null;
  oldPath: string | null;
};

export type Timeline = { ok: boolean; error?: string; repoRoot: string | null; repoPath?: string; isDirectory?: boolean; uncommitted?: boolean; entries: TimelineEntry[] };

/** What get-file-timeline-diff answers: the two versions of the file at a commit. */
export type FileTimelineDiff = { ok: boolean; error?: string; oldContent?: string; newContent?: string; path?: string };

// --- Worktrees ---

export type WorktreeKind = 'main' | 'axiboard' | 'claude' | 'codex' | 'classic' | 'other';

/** One worktree of get-project-worktrees. */
export type Worktree = {
  path: string;
  head: string;
  branch: string;
  detached: boolean;
  bare: boolean;
  locked: boolean;
  lockReason: string;
  prunable: boolean;
  prunableReason: string;
  isMain: boolean;
  exists: boolean;
  kind: WorktreeKind;
  /** The project folder itself, a repository of its own: never removed from the tab. */
  projectFolder?: boolean;
  attached: boolean;
  attachedMode: 'in-place' | 'worktree' | null;
  /** The path as the project stored it, when it differs from git's (a symlink). */
  attachedPath: string | null;
  /** Null when git could not tell (a missing folder, a bare repository). */
  dirty: boolean | null;
  ahead: number | null;
  behind: number | null;
  lastCommit: { hash: string; time: number; subject: string } | null;
  created: number | null;
  /** The latest of its last commit, a file changed since and its creation; missing from an older desktop. */
  modified?: number | null;
};

export type WorktreeRepository = {
  /** git's common folder: the same for every worktree of the repository. */
  id: string;
  commonDir: string;
  name: string;
  mainPath: string;
  bare: boolean;
  /** Found inside an attached folder that is not itself the repository. */
  nested: boolean;
  /**
   * The project's attached folders that lead to this repository (a folder can be a worktree of it or hold it),
   * which is how its chip maps to the Git tab's folder selection. Missing from an older desktop.
   */
  attachedFolders?: string[];
  error?: string;
  worktrees: Worktree[];
};

export type SortOrder = 'default' | 'modifiedDesc' | 'modifiedAsc' | 'createdDesc' | 'createdAsc' | 'nameAsc' | 'nameDesc' | 'changesFirst';
export type StartAfter = 'none' | 'claude' | 'codex' | 'opencode' | 'terminal';

export type WorktreeSettings = {
  pathTemplate: string;
  copyPatterns: string[];
  copyIgnores: string[];
  postCreateCmd: string;
  /** Whether the post-create command also runs in the worktrees agents create; a desktop from before has none. */
  postCreateForAgents?: boolean;
  preRemoveCmd: string;
  startAfterCreate: StartAfter;
  sortOrder: SortOrder;
  collapsedGroups: string[];
};

export type WorktreeListing = { ok: true; repositories: WorktreeRepository[]; settings: WorktreeSettings; homeDir: string };

/** list-worktree-branches. */
export type Branches = {
  local: { name: string; head: string; upstream: string }[];
  remote: { name: string; remote: string; head: string }[];
  /** Branch → the worktree that has it checked out. */
  checkedOut: Record<string, string>;
  defaultBranch: string | null;
  mainBranch: string;
};

/** worktree-remove answers with ok, or an error and why (dirty, locked, the pre-remove command failed). */
export type RemoveResult = {
  ok?: boolean;
  error?: string;
  dirty?: boolean;
  locked?: boolean;
  hookFailed?: boolean;
  output?: string;
  branch?: string;
  branchDeleted?: boolean;
  branchError?: string | null;
  unmerged?: boolean;
};

export type MergedWorktree = { path: string; branch: string; exists: boolean; dirty: boolean; locked: boolean; eligible: boolean; reason: string; fresh: boolean };
export type MergedList = { ok: true; base: string; worktrees: MergedWorktree[] };

export type PrunePreview = {
  ok: true;
  worktrees: { path: string; branch: string; reason: string }[];
  /** The project's worktree folders that are gone from disk. */
  staleFolders: { path: string; branch: string }[];
};

/** What worktree-prune answers. */
export type PruneResult = { ok?: boolean; error?: string; pruned: number; detached: number };

/** What worktree-move answers. */
export type WorktreeMoveResult = { ok?: boolean; error?: string; path?: string };

/** What set-worktree-settings answers. */
export type WorktreeSettingsResult = { ok?: boolean; error?: string; settings?: WorktreeSettings };

/** What suggest-worktree-path answers. */
export type SuggestedWorktreePath = { ok?: boolean; path?: string };

/** What get-folder-git-status answers. */
export type FolderGitAnswer = { git: boolean; branch?: string | null };

/** What find-folder-repositories answers: each repository inside a folder. */
export type FolderRepositories = { ok?: boolean; error?: string; repos?: { path: string; rel: string; kind?: string }[]; limited?: boolean };

/** What list-env-files answers: the env files a new worktree can copy, and the ones it copies by default. */
export type WorktreeEnvFiles = { files: string[]; defaults: string[] };

/** One commit of worktree-changes' unpushed list (git.js parseLogWithStat). */
export type UnpushedCommit = {
  hash: string;
  shortHash: string;
  author: string;
  /** Milliseconds. */
  time: number;
  subject: string;
  files: number;
  insertions: number;
  deletions: number;
};

/**
 * What the commits were compared with: the branch's upstream, every remote
 * branch (no upstream), the main worktree's branch (no remote at all), or
 * nothing.
 */
export type UnpushedKind = 'upstream' | 'remotes' | 'local' | 'none';

export type Unpushed = { kind: UnpushedKind; base: string; total: number; commits: UnpushedCommit[]; truncated: boolean };

/** worktree-changes (worktrees.js worktreeChanges). */
export type WorktreeChanges = {
  ok: true;
  path: string;
  isMain: boolean;
  branch: string;
  detached: boolean;
  head: string;
  locked: boolean;
  operation: string | null;
  ahead: number | null;
  behind: number | null;
  changes: Change[];
  /** Every changed file; `changes` holds the first 2000. */
  changesTotal: number;
  stats: { insertions: number; deletions: number } | null;
  lastCommit: { hash: string; shortHash: string; author: string; date: string; subject: string } | null;
  unpushed: Unpushed;
};

/** What worktree-file-diff answers. */
export type FileDiff = { ok: true; path: string; diff: string; truncated: boolean };

// --- Env files ---

/**
 * One row of the Preload tab, as the desktop's project-env-files gives it
 * (projects.js envFilesState): the project folder or an attached folder, its
 * local.sh, whether that exists, and whether Git ignores it (null outside
 * a repository).
 */
export type EnvFileEntry = {
  path: string;
  kind: 'project' | 'folder' | 'worktree';
  filePath: string;
  exists: boolean;
  gitIgnored: boolean | null;
};

export type EnvFilesState = { ok: true; fileName: string; entries: EnvFileEntry[] };

// --- Git Graph settings, comparisons and details ---

/** get-git-graph-repo-config. */
export type RepoConfigAnswer = { ok?: boolean; error?: string; config?: RepoConfig };

/** get-git-graph-global-preferences. */
export type GraphPreferencesAnswer = { ok?: boolean; error?: string; preferences?: { [key: string]: unknown; graphColours?: string[] } };

/** get-git-graph-compare-detail. */
export type CompareDetail = { ok?: boolean; error?: string; files?: FileChange[] };

/** create-git-graph-archive. */
export type ArchiveAnswer = { ok?: boolean; error?: string; absPath?: string };

export type TagDetails = { tagger: string | null; email: string | null; date: string | null; message: string; commitHash: string };

/** get-git-graph-tag-details. */
export type TagDetailsAnswer = { ok?: boolean; error?: string; tag: TagDetails };

/** read-git-graph-avatar: the author's picture as a data: address, null when there is none or the pictures are off. */
export type AvatarPicture = { ok?: boolean; error?: string; picture?: string | null };

/** export-git-graph-repo-config. */
export type ExportConfigAnswer = { ok?: boolean; error?: string; path?: string };

export type GitIdentity = { name?: string | null; email?: string | null };

/** get-git-graph-user-details. */
export type UserDetailsAnswer = { ok?: boolean; error?: string; details?: { local?: GitIdentity; global?: GitIdentity } };

/** worktree-create. */
export type CreatedWorktree = { ok?: boolean; error?: string; worktree: { path: string; branch: string; mainPath: string }; attached: boolean; copied: string[]; warnings: string[]; postCreateCmd: string };

/** get-git-graph-file-at-revision. */
export type FileAtRevision = { ok?: boolean; error?: string; content?: string };
