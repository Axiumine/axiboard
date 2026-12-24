// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// sources-files.ts — what the sources of the project's files and settings give (sources.ts): its files, its brief and
// its memory, local.sh and the sessions that started before it changed, its folders, its language servers, what waits for
// a review in the agents' setup, and the room it takes in the database.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** A folder of the project that could not be looked at, and why. */
type UnreadFolder = { folder: string; message: string };

/** `path` is from the project's folder; `at` is when the file came to be there. */
type ProjectFile = { path: string; at: number };

/** The files that came last in the project's folder, latest first; `isPart`: there are too many to have looked at all; `hasMore`: these are not all that were found. */
type RecentSource = { files: ProjectFile[]; isPart: boolean; hasMore?: true };

/** The files added to the project, latest first: some of `total`. */
type AddedSource = { files: ProjectFile[]; total: number };

/** `path` is whole; `folder` is where it is, from the name of the project's folder that has it. */
type PinnedFile = { path: string; folder: string; /** Its disk does not answer. */ isAway?: true };
/** In the order the user gave them. */
type PinnedSource = { files: PinnedFile[] };

/** An entry of the project's memory: what it is about, and how it begins. */
type MemoryEntry = { title: string; text: string };
/** Latest first; `lines` is how many the file has, null when it was too large to read all of it. */
type MemoryFileSource = { entries: MemoryEntry[]; lines: number | null };

/** How the brief begins, without what Axiboard keeps in it, a line for each paragraph, item or heading. */
type BriefSource = { lines: { text: string; strong?: true }[] };

type EnvFolder = {
  path: string;
  isOwn: boolean;
  hasFile: boolean;
  /** Null without a file, where there is no repository, or when nobody could tell. */
  isIgnored: boolean | null;
  /** Why it could not be looked at: nobody knows whether it has one. */
  unread?: string;
};
/** Whether each folder of the project has a local.sh. What is in it is never read. */
type EnvSource = { folders: EnvFolder[] };

/** A session that started before a local.sh its shell had loaded was changed. */
type StaleSession = {
  sessionId: string;
  title: string;
  /** The folder of the project it works in. */
  folder: string;
  startedAt: number;
  busy: boolean;
};
type RestartSource = {
  /** The first to start is the first. */
  sessions: StaleSession[];
  /** How many of OpenCode run beside a changed local.sh: nobody can tell what its server started with. */
  openCode: number;
  unread: UnreadFolder[];
};

type LspServer = { id: string; label: string; state: 'on' | 'off' | 'missing' };
type LspSource = { servers: LspServer[] };

/** The folders with files of the agents' setup that changed since they were last reviewed. */
type SetupSource = { folders: { path: string; name: string; files: number }[] };

type AttachedFolder = {
  path: string;
  name: string;
  isWorktree: boolean;
  /** The branch the project has it for: a worktree's. */
  branch: string | null;
  /** Why it cannot be worked in now: it is not there any more, or it cannot be opened. */
  trouble?: { isGone: boolean; message: string };
};
type FoldersSource = { folders: AttachedFolder[] };

/** The room the project takes in the database, and what it has there from more than `days` days ago. */
type SpaceSource = { bytes: number; actions: number; sessions: number; days: number };

export type {
  AddedSource, AttachedFolder, BriefSource, EnvFolder, EnvSource, FoldersSource, LspServer, LspSource, MemoryEntry, MemoryFileSource, PinnedFile, PinnedSource,
  ProjectFile, RecentSource, RestartSource, SetupSource, SpaceSource, StaleSession, UnreadFolder,
};
