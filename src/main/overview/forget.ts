// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Overview keeps of a project goes with it, in the transaction that deletes the project
// (maintenance/project-data.ts): its layout, its last visit, and the marks of its sessions.
import type Database from 'better-sqlite3';
import { OverviewLayouts } from './layouts';
import { SessionMarks, Visits } from './visits';

export function forgetOverview(database: Database.Database, projectId: string, sessionIds: readonly string[]): void {
  new OverviewLayouts(database).forget(projectId);
  new Visits(database).forget(projectId);
  new SessionMarks(database).forget(sessionIds);
}
