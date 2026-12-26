// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The in-memory stand-ins for db.ts's tables (testing/memory-plan-db.js, testing/projects-fixture.js): declarations only.
import type { PlanDb, PlanDocRevisionRow, PlanDocRow, PlanEntryRow, PlanImportRow, PlanStoreKind } from '../src/main/plan-types';

export type { PlanDb, PlanEntryRow, PlanStoreKind, PlanImportRow };
export type { PlanEntryKind, PlanEntryPatch } from '../src/main/plan-types';

/** A row of a table the fake keeps: the columns it was given, no more. */
export interface Row {
  [column: string]: unknown;
}

/** The rows another fake keeps and shares with the plan's tables. */
export interface SharedRows {
  projects?: () => { id: string; planStore?: unknown }[];
  links?: () => Row[];
}

export interface PlanRows {
  docs: Map<string, PlanDocRow>;
  revisions: (PlanDocRevisionRow & { projectId: string })[];
  entries: PlanEntryRow[];
  imports: PlanImportRow[];
  importId: number;
  stores: Map<string, PlanStoreKind>;
  links?: Row[];
}

export type MemoryPlanDb = PlanDb & { planRows: PlanRows };

export interface ProjectRow extends Row {
  id: string;
  slug?: string;
  planStore?: unknown;
}

export interface FolderRow extends Row {
  projectId: string;
  path: string;
  sortOrder?: number;
}

export interface TrackRow extends Row {
  id: string;
  projectId: string;
}

export interface ScheduleRow extends Row {
  id: string;
  projectId?: string | null;
  trackId?: string | null;
  sourceFile?: string;
}

/** What the fake keeps of a session. */
export interface MetaRow extends Row {
  projectId?: string | null;
  trackId?: string | null;
}

export interface ProjectTables {
  projects: ProjectRow[];
  folders: FolderRow[];
  tracks: TrackRow[];
  schedules: ScheduleRow[];
  scheduleImports: Set<string | undefined>;
  settings: Map<string, unknown>;
  meta: Map<string, MetaRow>;
  launches?: [string, Row][];
  links?: Row[];
}

/** The methods of db.ts that projects.ts calls, over the rows above. */
export interface ProjectsFakeDb {
  rows: ProjectTables;
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
  listSchedules(): ScheduleRow[];
  listSchedulesByProject(projectId: string): ScheduleRow[];
  getSchedule(id: string): ScheduleRow | null;
  insertSchedule(row: ScheduleRow): void;
  getImportedScheduleFiles(): (string | undefined)[];
  importLegacySchedule(row: ScheduleRow): boolean;
  updateSchedule(id: string, patch: Row): number;
  deleteSchedule(id: string): void;
  recordScheduleRun(scheduleId: string, sessionId: string, at: string): void;
  listProjects(): ProjectRow[];
  getProject(id: string): ProjectRow | null;
  getProjectBySlug(slug: string): ProjectRow | null;
  insertProject(row: ProjectRow): void;
  updateProject(id: string, patch: Row): number;
  deleteProject(id: string, clean?: () => void): void;
  listProjectFolders(projectId: string): FolderRow[];
  listAllProjectFolders(): FolderRow[];
  upsertProjectFolder(row: FolderRow): void;
  deleteProjectFolder(projectId: string, folderPath: string): void;
  listTracks(projectId: string): TrackRow[];
  listAllTracks(): TrackRow[];
  getTrack(id: string): TrackRow | null;
  insertTrack(row: TrackRow): void;
  updateTrack(id: string, patch: Row): number;
  deleteTrack(id: string): void;
  setSessionAssignment(sessionId: string, projectId?: string | null, trackId?: string | null): void;
  setSessionLaunch(sessionId: string, launch: Row): void;
  insertPlanLink(row: Row): void;
  listPlanLinks(projectId: string): Row[];
}
