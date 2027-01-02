// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's tasks (tasks.json) for a paired phone: list them, see a run,
// start, stop and restart, and type into a running one. Only for the folders
// of a project (project roots and attached folders) and those that sessions
// ran in, which the Sessions lists show, whatever folder the phone names. Resizing is not offered: it would reflow the desktop's view.
// The phone asks per project, so list-tasks-for-projects is not offered
// either. Task output and state changes reach phones as events.

import { allow, allowEvent } from './remote-api';
import { isInt, isPath, optional } from './remote-checks';
import { onShownRun } from './task-shown-run';

/** The task manager's methods a phone reaches (task-manager.js, still JS). */
interface TaskManager {
  listTasks(projectPath: string): unknown;
  getRun(projectPath: string, label: string): unknown;
  startTask(projectPath: string, label: string): unknown;
  stopTask(projectPath: string, label: string): unknown;
  restartTask(projectPath: string, label: string): unknown;
  stopAllTasks(projectPath: string): unknown;
  sendInput(projectPath: string, label: string, data: string): unknown;
}

const isString =
  (max: number) =>
  (v: unknown): boolean =>
    typeof v === 'string' && v.length <= max;
const isLabel = isString(200);
/** When the run on the phone's screen started, which names it (task-shown-run.ts). */
const isStart = optional(isInt(0, Number.MAX_SAFE_INTEGER));

allow('list-project-tasks', [isPath], { local: true });
// The same for a folder that is in no project: a computer without it refuses such a folder to all of these.
allow('list-folder-tasks', [isPath], { local: true });
allow('get-task-run', [isPath, isLabel], { local: true });
allow('start-task', [isPath, isLabel], { local: true });
allow('stop-task', [isPath, isLabel, isStart], { local: true });
allow('restart-task', [isPath, isLabel, isStart], { local: true });
allow('stop-all-tasks', [isPath], { local: true });
allow('task-input', [isPath, isLabel, isString(65536)], { local: true });

allowEvent('task-output');
allowEvent('task-state-changed');

/**
 * The local methods for createRemoteApi, over `taskManager` (task-manager.js),
 * each answering { error: 'Not a folder of a project' } without calling it for
 * a folder `roots()` does not list and no session ran in.
 */
function createRemoteTasks({ roots, isSessionFolder, taskManager }: { roots: () => string[]; isSessionFolder: (folder: string) => boolean; taskManager: TaskManager }) {
  const refused = { error: 'Not a folder of a project' };
  const inFolder =
    <A extends unknown[]>(call: (projectPath: string, ...rest: A) => unknown) =>
    (_client: unknown, projectPath: string, ...rest: A) =>
      roots().includes(projectPath) || isSessionFolder(projectPath) ? call(projectPath, ...rest) : refused;
  return {
    methods: {
      'list-project-tasks': inFolder((projectPath) => taskManager.listTasks(projectPath)),
      'list-folder-tasks': inFolder((projectPath) => taskManager.listTasks(projectPath)),
      'get-task-run': inFolder((projectPath, label: string) => taskManager.getRun(projectPath, label)),
      'start-task': inFolder((projectPath, label: string) => taskManager.startTask(projectPath, label)),
      'stop-task': inFolder((projectPath, label: string, startedAt?: number) =>
        onShownRun(
          () => taskManager.getRun(projectPath, label),
          startedAt,
          () => taskManager.stopTask(projectPath, label),
        ),
      ),
      'restart-task': inFolder((projectPath, label: string, startedAt?: number) =>
        onShownRun(
          () => taskManager.getRun(projectPath, label),
          startedAt,
          () => taskManager.restartTask(projectPath, label),
        ),
      ),
      'stop-all-tasks': inFolder((projectPath) => taskManager.stopAllTasks(projectPath)),
      // Not an IPC handler on the desktop (ipcMain.on): the task manager is called directly.
      'task-input': inFolder((projectPath, label: string, data: string) => taskManager.sendInput(projectPath, label, data)),
    },
  };
}

export { createRemoteTasks };
