// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan written back as Markdown, and what a project's plan is kept in (plan-migration.ts).

import fs from 'fs';
import path from 'path';
import { messageOf } from '../common/unknown-values';
import type { PlanStoreKind } from './plan-types';
import type { MigrationContext, PlanProject } from './plan-migration-context';
import { backupRoot, fileStamp, flushDir, isDirectory, writeDurable } from './plan-migration-files';

type Exported = { ok: true; dir: string } | { error: string };

/** The same files into a folder of the caller's (made here), flushed to the disk. */
export function exportFilesTo({ store }: MigrationContext, project: PlanProject, dir: string): Exported {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const texts = store.markdown(project.id, project.name);
    for (const name of ['plan-tracker.md', 'todos.md'] as const) writeDurable(path.join(dir, name), texts[name]);
    flushDir(dir);
  } catch (err) {
    return { error: messageOf(err) };
  }
  return { ok: true, dir };
}

/**
 * The plan as plan-tracker.md and todos.md, the files of 1.5 and earlier,
 * into .axiboard-backup/<prefix>-<time>/: for git, for sharing, or to go back.
 */
export function exportFiles(ctx: MigrationContext, project: PlanProject, prefix = 'export'): Exported {
  if (!isDirectory(project.root)) return { error: `The project folder is not there: ${project.root}` };
  return exportFilesTo(ctx, project, path.join(backupRoot(project), `${prefix}-${fileStamp(ctx.now())}`));
}

/** The folder with the backup of the move, when the project has one. */
export function backupDir({ db }: MigrationContext, projectId: string): string | null {
  const last = db
    .listPlanImports(projectId)
    .flatMap((imp) => (imp.kind === 'migration' && imp.backupPath ? [imp.backupPath] : []))
    .at(-1);
  return last ? path.dirname(last) : null;
}

export function storeOf({ db }: MigrationContext, projectId: string): PlanStoreKind {
  return db.getProject(projectId)?.planStore === 'db' ? 'db' : 'files';
}
