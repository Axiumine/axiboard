// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the project helpers read (the project tree of the shell, a session row of the
// sidebar), as far as legacy projects-view.js touched them. Rows carry more fields than
// are named here; they pass through untouched.

import type { OtherCli } from '../../../../shared/src/other-cli';
import type { SessionOrigin } from '../../../../shared/src/session-origin';
import type { PlanArchive } from '../../../common/ipc/plan-api';
import type { ProjectTask } from '../task-runner/model';
import type { FilesUi } from '../project-files/files-ui-types';

export interface PSession {
  sessionId: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  firstPrompt?: string | null;
  type?: string;
  runtime?: string;
  trackId?: string | null;
  projectId?: string | null;
  projectPath?: string;
  formerTrackName?: string | null;
  scheduleId?: string | null;
  archived?: number | boolean;
  starred?: number | boolean;
  modified?: string;
  messageCount?: number;
  /** Its place in its project's Pinned group. */
  pinRank?: number | null;
  launchedBy?: string | null;
  /** The name of the app outside Axiboard that started it. */
  launchedFrom?: string;
  /** Where the user started it from, when not from the window. */
  origin?: SessionOrigin;
  squadName?: string | null;
  /** The CLI the user added that this terminal runs. */
  otherCli?: OtherCli;
  [key: string]: unknown;
}

export interface PTrack {
  id: string;
  name: string;
  sessions: PSession[];
  cwd?: string | null;
  cli?: string | null;
  [key: string]: unknown;
}

export interface PFolder {
  path: string;
  mode?: string;
  /** A worktree's own branch. */
  branch?: string;
  /** The repository a worktree was made from. */
  sourcePath?: string;
  [key: string]: unknown;
}

export interface PProject {
  id: string;
  name: string;
  slug?: string;
  root: string;
  defaultCwd?: string | null;
  claudeConfigDir?: string | null;
  sharedBranch?: boolean;
  branchName?: string | null;
  iconUrl?: string | null;
  status?: string;
  snoozedUntil?: string | null;
  starRank?: number | null;
  lastActivity?: string | number;
  modified?: string | number;
  folders?: PFolder[];
  /** The files copied into the project folder's added-files/. */
  addedFiles?: { name: string; relativePath: string }[];
  addedFilesPath?: string;
  sessions: PSession[];
  tracks?: PTrack[];
  [key: string]: unknown;
}

/** What a track's tag reads of its project (the "No project" stand-in has a null id). */
export type TracksOf = { id: unknown; tracks?: PTrack[] };

export interface ProjectTree {
  projects?: PProject[];
  [key: string]: unknown;
}

/** A project's navigation state: the tab on screen and the session the Session tab shows. */
export interface ProjectNavigation {
  tab: string;
  sessionId: string | null;
}

/** The Projects view's UI state (legacy projectsUi): sidebar and page state, partly kept in storage. */
export interface ProjectsUi {
  selectedProjectId: string | null;
  navigationByProject: Map<string, ProjectNavigation>;
  trackByProject: Record<string, string>;
  groupMode: string;
  expandedProjects: Record<string, boolean>;
  searchDrawerOverride: Map<string, boolean>;
  otherOpen: boolean;
  otherFolders: Record<string, boolean>;
  expandedLists: Record<string, boolean>;
  working: boolean;
  doneOpen: boolean;
  snoozedOpen: boolean;
  doneCardsOpen: Record<string, boolean>;
  snoozedKey: string;
  archivedOpen: Record<string, boolean>;
  /** `${projectId}:${name}`: a project file as the page last read it (project-page/project-files.ts). */
  files: Map<string, { content: string; at: number; archive?: PlanArchive }>;
  /** By project id: what get-project-git-status said of its folders (project-page/folder-git.tsx). */
  git: Map<string, { at: number; byPath?: Record<string, { git?: boolean; branch?: string; dirty?: boolean }> }>;
  /** The "Saved" mark of a setting, kept while the tab is drawn again (project-page/settings.tsx). */
  savedFlash?: { id?: string; until: number };
  /** The sessions the last render listed for a search. */
  searchShown?: PSession[];
  /** The Files tab's state of each project. */
  filesByProject?: Record<string, FilesUi>;
  [key: string]: unknown;
}

/** A folder's tasks as task-runner.js keeps them. */
export interface TaskEntry {
  tasks?: ProjectTask[];
  error?: string | null;
  hasTaskFile?: boolean;
}

/** What a New session click hands to the launch popover. */
export interface LaunchTarget {
  projectPath: string;
  projectId: string;
  trackId: string | null;
  projectName: string;
}

/** A session menu or chip's launch index (session-launches). */
export interface LaunchIndex {
  parentOf(id: string): PSession | null;
  childrenOf(id: string): PSession[];
}

export interface LaunchChip {
  text: string;
  title: string;
}

export interface LaunchMenuItem {
  label: string;
  hint?: string;
  submenu?: LaunchMenuItem[];
  onClick?: () => unknown;
}

export interface LaunchGroup {
  key: string;
  label: string;
  last?: boolean;
}
