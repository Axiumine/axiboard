// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the calls of window.api (types.d.ts) that the Changes tab and the commit dialog make.

/** A changed file of a repository. */
export interface GitChange {
  path: string;
  status: string;
  indexStatus?: string;
  worktreeStatus?: string;
  oldPath?: string;
}

/** The commit a branch started from, and the main branch that says so. */
export interface BranchBase {
  ref: string;
  commit: string;
}

export interface GitCommit {
  subject: string;
  shortHash: string;
  author: string;
  date: string;
}

/** A repository of the project: its branch, its last commits and its changes. */
export interface GitRepo {
  path: string;
  git: boolean;
  branch?: string;
  upstream?: string | null;
  ahead: number | null;
  behind: number | null;
  head?: string;
  detached?: boolean;
  operation?: string | null;
  commits: GitCommit[];
  stats: { insertions: number; deletions: number };
  changes: GitChange[];
  /** Too many untracked files to list: each untracked folder is one change, its path ending in "/". */
  untrackedFolded?: boolean;
  /** The changes are all those of its branch, from here to the files on disk: they are only read. */
  base?: BranchBase;
  /** Why the desktop could not read this repository; the fields above are then empty. */
  error?: string;
}

/** get-project-git-info. */
export interface GitInfoAnswer {
  ok?: boolean;
  error?: string;
  repositories?: GitRepo[];
}

/** get-project-git-diff. */
export interface GitDiffAnswer {
  ok?: boolean;
  diff?: string;
  truncated?: boolean;
  diffId?: string;
  error?: string;
}

/** What staging, discarding and ignoring answer; `FOLDER` (with `folders`) when an ignore would take whole folders. */
export interface GitActionAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  failed?: { path: string; error: string }[];
  folders?: { path: string; files: number | null }[];
}

/** The message main wrote for what is staged. */
export interface GitCommitMessageAnswer {
  ok?: boolean;
  error?: string;
  empty?: boolean;
  message?: string;
}

/** A file opened in the Changes tab's edit mode, and what a save of it answers. */
export interface GitEditFileAnswer {
  ok?: boolean;
  error?: string;
  code?: string;
  version?: unknown;
  base?: string;
  content?: string;
}
