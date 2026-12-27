// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's tasks (tasks.json): listed, their run, started, stopped,
// restarted, typed into and resized. Task processes live outside the AI
// sessions (task-manager.js). Moved from main.js unchanged; register() is
// called where main.js registered the handlers, and main.js's state is read
// through `get` when a page asks.

import { onShownRun } from '../task-shown-run';
import type { IpcMainLike, Method } from './handler-types';

export interface TasksDeps {
  taskManager: Record<'listTasks' | 'listTasksForProjects' | 'getRun' | 'startTask' | 'stopTask' | 'stopAllTasks' | 'restartTask' | 'sendInput' | 'resize', Method>;
}

export function register(ipcMain: IpcMainLike, get: () => TasksDeps): void {
  ipcMain.handle('list-project-tasks', (_event: unknown, projectPath: unknown) => get().taskManager.listTasks(projectPath));
  ipcMain.handle('list-tasks-for-projects', (_event: unknown, projectPaths: unknown) => get().taskManager.listTasksForProjects(projectPaths));
  ipcMain.handle('get-task-run', (_event: unknown, projectPath: unknown, label: unknown) => get().taskManager.getRun(projectPath, label));
  ipcMain.handle('start-task', (_event: unknown, projectPath: unknown, label: unknown) => get().taskManager.startTask(projectPath, label));
  // `startedAt` names the run on screen (task-shown-run.ts); a page that shows no run leaves it out.
  ipcMain.handle('stop-task', (_event: unknown, projectPath: unknown, label: unknown, startedAt?: unknown) => {
    const { taskManager } = get();
    return onShownRun(
      () => taskManager.getRun(projectPath, label),
      startedAt,
      () => taskManager.stopTask(projectPath, label),
    );
  });
  ipcMain.handle('stop-all-tasks', (_event: unknown, projectPath: unknown) => get().taskManager.stopAllTasks(projectPath));
  ipcMain.handle('restart-task', (_event: unknown, projectPath: unknown, label: unknown, startedAt?: unknown) => {
    const { taskManager } = get();
    return onShownRun(
      () => taskManager.getRun(projectPath, label),
      startedAt,
      () => taskManager.restartTask(projectPath, label),
    );
  });
  ipcMain.on('task-input', (_event: unknown, projectPath: unknown, label: unknown, data: unknown) => get().taskManager.sendInput(projectPath, label, data));
  ipcMain.on('task-resize', (_event: unknown, ...[projectPath, label, cols, rows]: [projectPath: unknown, label: unknown, cols: unknown, rows: unknown]) => get().taskManager.resize(projectPath, label, cols, rows));
}
