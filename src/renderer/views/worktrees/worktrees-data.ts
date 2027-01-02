// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data of the Worktrees tab's list: what main's worktrees.js sends, what the tab keeps of it, the sessions
// running, and the tables of the sort orders, filters and labels. worktrees-list.ts gives them out again.

// --- Data the list is given (what main's worktrees.js sends) ---

export interface WorktreeCommit {
  time?: number | null;
  subject?: string;
}

export interface Worktree {
  path: string;
  /** The path the project stored it under, when that is not git's (a symlink). */
  attachedPath?: string | null;
  branch?: string | null;
  head?: string | null;
  detached?: boolean;
  bare?: boolean;
  isMain?: boolean;
  /** Where the worktree came from: 'main', 'axiboard', 'claude', 'codex', 'classic' or 'other'. */
  kind?: string;
  locked?: boolean;
  lockReason?: string | null;
  prunableReason?: string | null;
  exists?: boolean;
  attached?: boolean;
  /** The project folder itself (a repository of its own): never attached, moved or removed from the tab. */
  projectFolder?: boolean;
  hg?: boolean;
  dirty?: boolean | null;
  ahead?: number;
  behind?: number;
  modified?: number | null;
  created?: number | null;
  lastCommit?: WorktreeCommit | null;
}

/** A repository group: by git common directory. */
export interface WorktreeRepo {
  id: string;
  name: string;
  mainPath: string;
  worktrees?: Worktree[];
  error?: string | null;
  nested?: boolean;
  attachedFolders?: string[];
  /** The project folder's own repository, named "project" and listed first. */
  project?: boolean;
}

export interface WorktreeSettings {
  collapsedGroups?: string[];
  sortOrder?: string;
}

export interface WtNotice {
  /** 'busy', 'info', 'error'... */
  kind: string;
  text: string;
  output?: string | null | undefined;
}

/** What the tab keeps (legacy wtTabState), the part the list reads. */
export interface WorktreesState {
  repositories: WorktreeRepo[] | null;
  selectedRepo?: string | null;
  selectedRepos?: string[] | null;
  settings?: WorktreeSettings | null | undefined;
  query?: string;
  filter?: string;
  notice?: WtNotice | null;
}

/** The project the tab shows (the colors read its folders and root). */
export interface WorktreesProject {
  folders?: ({ path?: string } | null | undefined)[] | null;
  root?: string | null;
  id?: string;
}

/** A running session, as the shell keeps it (the fields this view reads). */
export interface LiveSession {
  sessionId: string;
  projectPath?: string | null;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  modified?: string | number | null;
  created?: string | number | null;
  [key: string]: unknown;
}

/** Running sessions by git's path of the worktree. */
export type LiveByPath = Map<string, LiveSession[]>;

// --- Constants ---

/** [key, label]: the sort orders. The main worktree stays first in every one. */
export const WT_SORT_ORDERS: readonly (readonly [string, string])[] = [
  ['default', 'Git order'],
  ['modifiedDesc', 'Last modified, newest first'],
  ['modifiedAsc', 'Last modified, oldest first'],
  ['createdDesc', 'Created, newest first'],
  ['createdAsc', 'Created, oldest first'],
  ['nameAsc', 'Name, A to Z'],
  ['nameDesc', 'Name, Z to A'],
  ['changesFirst', 'Uncommitted changes first'],
];

/** [key, label in the combo, what an empty list says]. */
export const WT_FILTERS: readonly (readonly [string, string, string])[] = [
  ['all', 'All worktrees', 'No worktrees'],
  ['changes', 'With uncommitted changes', 'No worktree has uncommitted changes'],
  ['unpushed', 'With unpushed commits', 'No worktree has unpushed commits'],
  ['running', 'With a running session', 'No session runs in a worktree'],
  ['attached', 'Attached to the project', 'No worktree is attached to the project'],
  ['unattached', 'Not attached', 'Every worktree is attached to the project'],
  ['locked', 'Locked', 'No worktree is locked'],
  ['missing', 'Folder missing', 'No worktree folder is missing'],
  ['claude', 'Made by Claude', 'No worktree was made by Claude'],
  ['codex', 'Made by Codex', 'No worktree was made by Codex'],
  ['axiboard', 'Made by this project', 'No worktree was made by this project'],
];

export const WT_START_OPTIONS: readonly (readonly [string, string])[] = [
  ['none', 'Nothing'],
  ['claude', 'A Claude session'],
  ['codex', 'A Codex session'],
  ['opencode', 'An OpenCode session'],
  ['terminal', 'A terminal'],
];

/** Badge text for where a worktree came from; the side-by-side default and anything else get none. */
export const WT_KIND_LABELS: Record<string, string> = { main: 'Main', axiboard: 'Project', claude: 'Claude', codex: 'Codex', classic: '', other: '' };
export const WT_KIND_HELP: Record<string, string> = {
  main: "The repository's main checkout",
  axiboard: 'A worktree of this Axiboard project',
  claude: 'Made by claude --worktree, in .claude/worktrees',
  codex: 'Made by Codex, in its worktrees folder',
  classic: 'Next to the repository, in <repo>.worktrees',
  other: 'A worktree somewhere else',
};

/** What a running session is doing, in the words of the project's session dots. */
export const WT_ACTIVITY_LABELS: Record<string, string> = { attention: 'Needs you', running: 'Working', awaiting: 'Awaiting', ready: 'Finished, not read yet', idle: 'Open' };
export const WT_ACTIVITY_ORDER: readonly string[] = ['attention', 'ready', 'running', 'awaiting', 'idle', ''];
