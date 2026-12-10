// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's files as its tabs and dialogs use them: the .env files a folder
// has (for a new worktree), the brief, a new or added file, the recent files,
// the Preload tab's local.sh files, the plan and its items, and the templates.
// Every handler delegates into projects.js. Moved from main.js unchanged;
// register() is called where main.js registered the handlers, and main.js's
// state is read through `get` when a page asks.

import type { IpcMainLike, Wrappers } from './handler-types';

type Method = (...args: unknown[]) => unknown;

interface PlanResult {
  ok?: boolean;
}

export interface ProjectFilesDeps {
  projects: Record<
    | 'listEnvFiles' | 'defaultEnvSelection' | 'saveBrief' | 'createProjectFile' | 'envFilesState' | 'createEnvFile'
    | 'excludeEnvFile' | 'addProjectFiles' | 'listRecentProjectFiles' | 'readProjectPlan' | 'adoptPlan' | 'listTemplates',
    Method
  > & Record<'setPlanItem' | 'appendPlanItem' | 'editPlanItem', (...args: unknown[]) => PlanResult | null | undefined>;
  emit(channel: string, ...args: unknown[]): void;
}

export function register(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => ProjectFilesDeps): void {
  // The .env files a folder has, and the ones the dialog ticks by default,
  // so a new worktree can be offered its repository's local environment.
  ipcMain.handle('list-env-files', guarded((folderPath: unknown) => ({
    ok: true,
    files: get().projects.listEnvFiles(String(folderPath || '')),
    defaults: get().projects.defaultEnvSelection(String(folderPath || '')),
  })));
  ipcMain.handle('save-project-brief', guarded((id: unknown, content: unknown) => get().projects.saveBrief(id, content)));
  ipcMain.handle('create-project-file', guarded((id: unknown, name: unknown, content: unknown) => get().projects.createProjectFile(id, name, content)));
  // The Preload tab: the local.sh of the project folder and of each attached
  // folder (projects.js envFilesState), made with + and kept out of Git on request.
  ipcMain.handle('project-env-files', guarded((id: unknown) => get().projects.envFilesState(id)));
  ipcMain.handle('create-project-env-file', guarded((id: unknown, folderPath: unknown) => get().projects.createEnvFile(id, folderPath)));
  ipcMain.handle('exclude-project-env-file', guarded((id: unknown, folderPath: unknown) => get().projects.excludeEnvFile(id, folderPath)));
  ipcMain.handle('add-project-files', guarded((id: unknown, sourcePaths: unknown) => get().projects.addProjectFiles(id, sourcePaths)));
  ipcMain.handle('list-recent-project-files', guarded((id: unknown) => get().projects.listRecentProjectFiles(id)));
  ipcMain.handle('get-project-plan', guarded((id: unknown) => get().projects.readProjectPlan(id)));
  // Every client hears of an edit, wherever it was made; the window redraws only what moved.
  const planEdited = (id: unknown, result: PlanResult | null | undefined) => { if (result?.ok) get().emit('project-plan-changed', id); return result; };
  ipcMain.handle('set-plan-item', guarded((id: unknown, kind: unknown, line: unknown, done: unknown) => planEdited(id, get().projects.setPlanItem(id, kind, line, done))));
  ipcMain.handle('append-plan-item', guarded((id: unknown, kind: unknown, text: unknown) => planEdited(id, get().projects.appendPlanItem(id, kind, text))));
  ipcMain.handle('edit-plan-item', guarded((id: unknown, kind: unknown, line: unknown, text: unknown) => planEdited(id, get().projects.editPlanItem(id, kind, line, text))));
  ipcMain.handle('adopt-plan', guarded((id: unknown, filename: unknown, opts: unknown) => get().projects.adoptPlan(id, filename, opts || {})));
  ipcMain.handle('list-templates', guarded(() => get().projects.listTemplates()));
}
