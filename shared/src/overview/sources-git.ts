// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-git.ts — what the sources of the project's Git and Mercurial repositories answer. They are read on the
// computer alone: nothing here asks a server, and what is said of an upstream is as of the last fetch.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { RepoPart } from './sources';

/** What is done with a changed file, in the words of the Changes view. */
type ChangeKind = 'modified' | 'conflicted' | 'untracked' | 'renamed' | 'deleted' | 'added';

/** The list of the Changes view a file is in: the conflicts, what the next commit takes, or the rest. */
type ChangeSide = 'merge' | 'staged' | 'unstaged';

/** `added` and `removed` are its lines; null for a binary file, and where they were not counted. */
type ChangedFile = {
  path: string;
  /** Where it was, for one that was renamed. */
  oldPath: string | null;
  /** The two letters of `git status`. */
  code: string;
  kind: ChangeKind;
  side: ChangeSide;
  added: number | null;
  removed: number | null;
};

/** Where a branch is against its upstream; the numbers are null when the upstream is not there any more. */
type Upstream = { name: string; ahead: number | null; behind: number | null };

/** A folder of the project under Git: the branch it is on and what is not committed in it. */
type GitState = {
  /** Null while no branch is checked out. */
  branch: string | null;
  /** Null before the first commit. */
  head: string | null;
  upstream: Upstream | null;
  /** The last fetch of the repository; null when git does not know. */
  fetchedAt: number | null;
  /** All the changed files; with `isLeast` some folders of new files count as one. */
  changed: number;
  isLeast: boolean;
  conflicts: number;
  /** The lines of all of them, binary files apart; null when they were not counted. */
  added: number | null;
  removed: number | null;
  /** The first of them, the conflicts before the others. */
  files: ChangedFile[];
};

/** Each folder of the project is a part, with one item: two worktrees of a repository are two. */
type GitSource = { parts: RepoPart<GitState>[] };

type CommitRef = { kind: 'head' | 'branch' | 'remote' | 'tag'; name: string };

type GraphCommit = {
  hash: string;
  parents: string[];
  subject: string;
  author: string;
  at: number;
  /** `head` is the branch that is checked out, or HEAD itself when none is. */
  refs: CommitRef[];
};

/** The latest commits of each repository, on every branch. */
type GraphSource = { parts: RepoPart<GraphCommit>[] };

type WorktreeItem = {
  path: string;
  name: string;
  /** Null while no branch is checked out in it. */
  branch: string | null;
  head: string;
  isMain: boolean;
  isLocked: boolean;
  /** Its folder is gone. */
  isMissing: boolean;
  /** Whether it has work that is not committed; null when it is not known. */
  isModified: boolean | null;
  upstream: Upstream | null;
  /** The live sessions that run in it. */
  sessions: { id: string; title: string }[];
};

type WorktreesSource = { parts: RepoPart<WorktreeItem>[] };

/** A worktree whose branch has nothing that the base does not have. `head` is the commit that was looked at, `repository` the main worktree. */
type MergedItem = { path: string; branch: string; head: string; base: string; repository: string };

type MergedSource = { parts: RepoPart<MergedItem>[] };

/** How many commits were made on a day, “2026-12-23” by the computer's date. */
type DayCount = { day: string; count: number };

/** A commit counts once, in however many branches, worktrees and clones it is. `from` is the first day looked at. */
type DaysSource = { today: string; from: string; parts: RepoPart<DayCount>[] };

type HgChangeset = { hash: string; subject: string; author: string; at: number };

type HgState = {
  /** The bookmark that is active, else the branch. */
  branch: string;
  changed: number;
  conflicts: number;
  /** The latest ones; `hasMore` when there are others before them. */
  changesets: HgChangeset[];
  hasMore: boolean;
};

/** Each Mercurial repository is a part, with one item. */
type HgSource = { parts: RepoPart<HgState>[] };

export type {
  ChangedFile, ChangeKind, ChangeSide, CommitRef, DayCount, DaysSource, GitSource, GitState, GraphCommit, GraphSource, HgChangeset, HgSource, HgState, MergedItem,
  MergedSource, Upstream, WorktreeItem, WorktreesSource,
};
