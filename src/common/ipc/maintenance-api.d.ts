// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { CompactResult, DatabaseState, OldDataDeleted, OldDataPart, ProjectDataState } from '../../../shared/src/maintenance-types';

/** What the settings ask of the main process about the database (src/main/maintenance/ipc.ts). */
export interface MaintenanceApi {
  getDatabaseSpace(): Promise<DatabaseState | { error: string }>;
  /** Writes the file again without what is empty; the answer comes when it is done. */
  compactDatabase(): Promise<CompactResult | { error: string }>;
  /** What the database has of a project, and what of it is from before a day (YYYY-MM-DD), when one is given. */
  getProjectData(projectId: string, day?: string): Promise<ProjectDataState | { error: string }>;
  /** Deletes what the project has from before a day, of the parts named. */
  deleteOldProjectData(projectId: string, day: string, parts: readonly OldDataPart[]): Promise<OldDataDeleted | { error: string }>;
  /** The room it takes changed, or it is being compacted. */
  onDatabaseChanged(callback: () => void): () => void;
}
