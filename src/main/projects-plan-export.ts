// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project written out as files (projects.ts).

import path from 'path';
import { BACKUP_DIR, type PlanMigration } from './plan-migration';
import { state } from './projects-state';
import { dataDir, isDirectory } from './projects-fs';
import { slugify } from './projects-root';
import { planInDb, planParts } from './projects-plan-state';
import type { ProjectRow } from './projects-types';

/** The plan as plan-tracker.md and todos.md, the files of 1.5 and earlier, into the project's .axiboard-backup folder. */
export function exportPlanFiles(projectId: string) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  return parts.migration.exportFiles(parts.project);
}

/** The folder with the backups and the exports of the plan, for the Plan tab's link. */
export function planBackupFolder(projectId: string) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const dir = path.join(parts.project.root, BACKUP_DIR);
  return isDirectory(dir) ? { ok: true, dir } : { error: 'This project has no backup of its plan files.' };
}

/** When the folder is not there or cannot take them: <data dir>/plan-exports/<slug>-<time>/. */
function keptInDataFolder(migration: PlanMigration, row: ProjectRow, folderError: string): { dir: string } | { error: string } {
  const name = `${row.slug || slugify(row.name) || row.id}-${migration.stamp()}`;
  const inData = migration.exportFilesTo(row, path.join(dataDir(), 'plan-exports', name));
  if ('dir' in inData) {
    state.log.info?.(`[projects] the plan of "${row.name}" is kept in ${inData.dir} (${folderError})`);
    return { dir: inData.dir };
  }
  state.log.error?.(`[projects] could not keep the plan of "${row.name}"`, folderError, inData.error);
  return { error: `The project was not removed: its plan could not be kept as files (${folderError}; ${inData.error}).` };
}

/**
 * Before a project's rows go, its plan as plan-tracker.md and todos.md: into its folder's
 * .axiboard-backup, or, when the folder is not there or cannot take them, into
 * the data folder. When neither can, the error: the project is not deleted, or
 * its plan would be lost.
 */
export function exportPlanBeforeDelete(row: ProjectRow): { dir: string | null } | { error: string } {
  const { planStore, planMigration } = state;
  if (!planStore || !planMigration || row.planStore !== 'db') return { dir: null };
  const shot = planStore.snapshot(row.id);
  if (!shot.plan.phases.length && !shot.todos.length) return { dir: null };
  const inFolder = planMigration.exportFiles(row, 'removed-project');
  return 'dir' in inFolder ? { dir: inFolder.dir } : keptInDataFolder(planMigration, row, inFolder.error);
}
