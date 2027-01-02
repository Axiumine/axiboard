// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's files as its tabs and dialogs use them: the .env files a folder
// has (for a new worktree), the brief, a new or added file, the recent files,
// the Preload tab's local.sh files, the plan and its items (in the database
// since 1.5, plan-store.ts), and the templates.
// Every handler delegates into projects.js. Moved from main.js unchanged;
// register() is called where main.js registered the handlers, and main.js's
// state is read through `get` when a page asks.

import type { IpcMainLike, Method, Wrappers } from './handler-types';
import { fieldsOf, textOr } from '../../common/unknown-values';
import { savingChosen } from '../text-line-ends';

interface PlanResult {
  ok?: boolean;
  error?: string;
}

export interface ProjectFilesDeps {
  projects: Record<'listEnvFiles' | 'defaultEnvSelection' | 'saveBrief' | 'createProjectFile' | 'envFilesState' | 'createEnvFile' | 'excludeEnvFile' | 'addProjectFiles' | 'listRecentProjectFiles' | 'readProjectPlan' | 'adoptPlan' | 'listTemplates' | 'applyPlanOps' | 'exportPlanFiles' | 'retryPlanMigration', Method> &
    Record<'setPlanItem' | 'appendPlanItem' | 'editPlanItem', Method<PlanResult | null | undefined>> & { planBackupFolder(id: unknown): { ok?: boolean; dir?: string; error?: string } };
  emit(channel: string, ...args: unknown[]): void;
  /** Opens a folder in the system's file manager: '' when it did, else why not (Electron's shell.openPath). */
  openPath(dir: string): Promise<string>;
}

export function register(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => ProjectFilesDeps): void {
  registerFolderFiles(ipcMain, { guarded }, get);
  registerPlan(ipcMain, { guarded }, get);
  registerPlanFiles(ipcMain, { guarded }, get);
  ipcMain.handle(
    'list-templates',
    guarded(() => get().projects.listTemplates()),
  );
}

/** The .env files of the folders, the brief, and new, added and recent files. */
function registerFolderFiles(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => ProjectFilesDeps): void {
  // The .env files a folder has, and the ones the dialog ticks by default,
  // so a new worktree can be offered its repository's local environment.
  ipcMain.handle(
    'list-env-files',
    guarded((folderPath: unknown) => ({
      ok: true,
      files: get().projects.listEnvFiles(textOr(folderPath)),
      defaults: get().projects.defaultEnvSelection(textOr(folderPath)),
    })),
  );
  ipcMain.handle(
    'save-project-brief',
    guarded((id: unknown, content: unknown, read: unknown) => savingChosen(fieldsOf(read)['eolChosen'], () => get().projects.saveBrief(id, content, read))),
  );
  ipcMain.handle(
    'create-project-file',
    guarded((id: unknown, name: unknown, content: unknown) => get().projects.createProjectFile(id, name, content)),
  );
  // The Preload tab: the local.sh of the project folder and of each attached
  // folder (projects.js envFilesState), made with + and kept out of Git on request.
  ipcMain.handle(
    'project-env-files',
    guarded((id: unknown) => get().projects.envFilesState(id)),
  );
  ipcMain.handle(
    'create-project-env-file',
    guarded((id: unknown, folderPath: unknown) => get().projects.createEnvFile(id, folderPath)),
  );
  ipcMain.handle(
    'exclude-project-env-file',
    guarded((id: unknown, folderPath: unknown) => get().projects.excludeEnvFile(id, folderPath)),
  );
  ipcMain.handle(
    'add-project-files',
    guarded((id: unknown, sourcePaths: unknown) => get().projects.addProjectFiles(id, sourcePaths)),
  );
  ipcMain.handle(
    'list-recent-project-files',
    guarded((id: unknown) => get().projects.listRecentProjectFiles(id)),
  );
}

/** The plan as it is read, adopted, and changed a line at a time. */
function registerPlan(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => ProjectFilesDeps): void {
  ipcMain.handle(
    'get-project-plan',
    guarded((id: unknown, opts?: unknown) => get().projects.readProjectPlan(id, opts || {})),
  );
  // Every client hears of an edit, wherever it was made (the plan's store sends
  // project-plan-changed after each change); the window redraws only what moved.
  // `expected`, when given: the text the window saw on that line; a line that holds another one is not changed.
  ipcMain.handle(
    'set-plan-item',
    guarded((...[id, kind, line, done, expected]: [id: unknown, kind: unknown, line: unknown, done: unknown, expected?: unknown]) => get().projects.setPlanItem(id, { kind, lineNo: line, expected }, done)),
  );
  ipcMain.handle(
    'append-plan-item',
    guarded((id: unknown, kind: unknown, text: unknown) => get().projects.appendPlanItem(id, kind, text)),
  );
  ipcMain.handle(
    'edit-plan-item',
    guarded((...[id, kind, line, text, expected]: [id: unknown, kind: unknown, line: unknown, text: unknown, expected?: unknown]) => get().projects.editPlanItem(id, { kind, lineNo: line, expected }, text)),
  );
  ipcMain.handle(
    'adopt-plan',
    guarded((id: unknown, filename: unknown, opts: unknown) => get().projects.adoptPlan(id, filename, opts || {})),
  );
}

/** The Plan tab's changes by id, the export, the backup folder and the Retry of a move. */
function registerPlanFiles(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => ProjectFilesDeps): void {
  // The Plan tab's own changes: the phases, items and todos by id, the plan's
  // text from the revision it read, the plan.md a session wrote after the move,
  // the export to Markdown, the backup folder and the Retry of a failed move.
  ipcMain.handle(
    'apply-plan-ops',
    guarded((id: unknown, ops: unknown) => get().projects.applyPlanOps(id, ops)),
  );
  ipcMain.handle(
    'export-plan-files',
    guarded((id: unknown) => get().projects.exportPlanFiles(id)),
  );
  ipcMain.handle(
    'retry-plan-migration',
    guarded((id: unknown) => get().projects.retryPlanMigration(id)),
  );
  ipcMain.handle(
    'open-plan-backup',
    guarded(async (id: unknown) => {
      const folder = get().projects.planBackupFolder(id);
      if (!folder.ok || !folder.dir) return { error: folder.error || 'This project has no backup of its plan files.' };
      const error = await get().openPath(folder.dir);
      return error ? { error } : { ok: true, dir: folder.dir };
    }),
  );
}
