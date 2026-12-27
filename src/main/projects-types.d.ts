// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows, inputs and calls the parts of the projects (projects.ts) use of db.ts and of what init() is given.

import type { PlanLinkInsert } from './plan-types';
import type { ScheduleRow, SchedulesDb } from './project-schedules';

// The rows and inputs of db.ts (a CommonJS module with no exported types), as the projects use them.
export interface ProjectRow {
  id: string;
  name: string;
  slug: string;
  root: string;
  status: string;
  sharedBranch: number;
  branchName: string | null;
  created: string;
  modified: string;
  defaultCwd: string | null;
  /** The Claude account chosen for it (claude-accounts.ts), null for none. */
  claudeConfigDir?: string | null;
  snoozedUntil: string | null;
  snoozedAt: string | null;
  starred: number | null;
  starRank: number | null;
  lspServers: string | null;
  icon: string | null;
  /** Where its plan is: 'files' until plan-migration.ts moved it, then 'db'. */
  planStore?: string | null;
  /** From when what is closed in its plan has its date (plan-marks.ts). */
  planDatesSince?: string | null;
}

export interface ProjectFolderRow {
  projectId: string;
  path: string;
  mode: string;
  sourcePath: string | null;
  branch: string | null;
  sortOrder: number;
}

export interface TrackRow {
  id: string;
  projectId: string;
  name: string;
  cwd: string | null;
  cli: string | null;
  status: string;
  sortOrder: number;
  created: string;
}

interface PlanLinkRow {
  id: number;
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at: string;
}

export interface ProjectInput {
  id: string;
  name: string;
  slug: string;
  root: string;
  status?: string | null;
  sharedBranch?: boolean | null;
  branchName?: string | null;
  created: string;
  modified: string;
}

interface ProjectFolderInput {
  projectId: string;
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  branch?: string | null;
  sortOrder?: number | null;
}

interface TrackInput {
  id: string;
  projectId: string;
  name: string;
  cwd?: string | null;
  cli?: string | null;
  status?: string | null;
  sortOrder?: number | null;
  created: string;
}

export type Patch = Record<string, unknown>;

/** The db.js methods the projects call. */
export interface ProjectsDb extends SchedulesDb {
  getSetting?: (key: string) => Record<string, unknown> | null | undefined;
  listProjects(): ProjectRow[];
  getProject(id: string): ProjectRow | null;
  getProjectBySlug(slug: string): ProjectRow | null;
  insertProject(row: ProjectInput): void;
  updateProject(id: string, patch: Patch): number;
  deleteProject(id: string, clean?: () => void): void;
  insertPlanLink(row: PlanLinkInsert): void;
  listPlanLinks(projectId: string): PlanLinkRow[];
  listProjectFolders(projectId: string): ProjectFolderRow[];
  listAllProjectFolders(): ProjectFolderRow[];
  upsertProjectFolder(row: ProjectFolderInput): void;
  deleteProjectFolder(projectId: string, folderPath: string): void;
  getTrack(id: string): TrackRow | null;
  listTracks(projectId: string): TrackRow[];
  listAllTracks(): TrackRow[];
  insertTrack(row: TrackInput): void;
  updateTrack(id: string, patch: Patch): number;
  deleteTrack(id: string, options: { archiveSessions: boolean }): string[];
  listSchedulesByProject(projectId: string): ScheduleRow[];
  setSessionAssignment(sessionId: string, projectId?: string | null, trackId?: string | null): void;
  setSessionLaunch(sessionId: string, launch?: { launchedBy?: string | null; squadId?: string | null; squadName?: string | null }): void;
}

export interface ProjectsLog {
  error?: (...args: unknown[]) => void;
  info?: (...args: unknown[]) => void;
}

/** A session as the sessions list hands it over: only the fields the projects read. */
export interface SessionLike {
  projectId?: string | null;
  trackId?: string | null;
  projectPath?: string | null;
  modified: string;
  [key: string]: unknown;
}

interface SessionFolderLike {
  sessions?: SessionLike[];
  [key: string]: unknown;
}

export type SessionFolders = (showArchived?: boolean) => SessionFolderLike[] | null | undefined;

export interface ActiveSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  projectId?: string | null;
  _openedAt?: number;
  realSessionId?: string;
}

export interface PlanCtx {
  activeSessions?: Iterable<[string, ActiveSession]>;
  send?: (channel: string, ...args: unknown[]) => void;
}

export interface ProjectsInitCtx {
  db: ProjectsDb;
  log?: ProjectsLog;
  buildProjectsFromCache: SessionFolders;
  notifyRendererProjectsChanged?: () => void;
  isHarnessId?: (id: string) => boolean;
  plansDir?: string;
  /** Is this one of the known Claude accounts (claude-accounts.ts). */
  isClaudeAccount?: (id: unknown) => boolean;
  /** The plans folder of each Claude account. */
  claudePlanDirs?: () => string[];
  templatesDir?: string | null;
  iconsDir?: string | null;
}
