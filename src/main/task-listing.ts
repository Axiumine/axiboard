// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project as the menu lists them, watched for changes, for task-manager.ts.

import fs from 'fs';
import path from 'path';

import { taskFileForWorkspace } from './task-config';
import { watchProject } from './task-watch';
import type { ProjectWatch } from './task-watch';
import type { LoadProjectTasksOptions, NormalizedTask, TaskSource } from './task-config';
import { messageOf, taskKey } from './task-runs';
import type { RunStore, SerializedRun, TaskLogger } from './task-runs';

export interface TaskListingSources {
  loadTasks: (projectPath: string, options?: LoadProjectTasksOptions) => NormalizedTask[];
  resolveParent: (projectPath: string) => string | null | undefined;
  send: (channel: string, ...args: unknown[]) => void;
  logger: TaskLogger;
}

interface ListedTask extends Omit<NormalizedTask, 'env'> {
  taskSource: TaskSource | null;
  env: undefined;
  run: SerializedRun | null;
}

/** Tells the window when the tasks of a project change. */
function createTaskWatches({ resolveParent, send, logger }: TaskListingSources) {
  const watchers = new Map<string, ProjectWatch>();

  function ensureWatch(projectPath: string): void {
    if (watchers.has(projectPath)) return;
    let timer: NodeJS.Timeout | null = null;
    const watch = watchProject({
      projectPath,
      inheritedDir: () => {
        const taskSource = taskFileForWorkspace(projectPath, fs.existsSync, resolveParent(projectPath));
        return taskSource?.inherited ? path.dirname(taskSource.filePath) : null;
      },
      changed: () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          send('project-tasks-changed', projectPath);
        }, 150);
      },
      // The next time the tasks are listed, the project is watched again.
      lost: () => {
        watchers.delete(projectPath);
      },
      log: (line) => logger.debug?.(line),
    });
    if (watch) watchers.set(projectPath, watch);
  }

  function closeWatches(): void {
    for (const watch of watchers.values()) watch.close();
    watchers.clear();
  }

  return { ensureWatch, closeWatches };
}

export function createListing(sources: TaskListingSources, { runs, serializeRun }: RunStore) {
  const { loadTasks, resolveParent } = sources;
  const { ensureWatch, closeWatches } = createTaskWatches(sources);

  function listTasks(projectPath: string): { tasks: ListedTask[]; error: string | null; hasTaskFile: boolean } {
    ensureWatch(projectPath);
    const parentPath = resolveParent(projectPath);
    const taskSource = taskFileForWorkspace(projectPath, fs.existsSync, parentPath);
    try {
      const tasks = loadTasks(projectPath, { parentPath: parentPath ?? null });
      return {
        tasks: tasks.map((task) => ({
          ...task,
          taskSource,
          env: undefined,
          run: serializeRun(runs.get(taskKey(projectPath, task.label))),
        })),
        error: null,
        hasTaskFile: !!taskSource,
      };
    } catch (error) {
      return { tasks: [], error: messageOf(error), hasTaskFile: !!taskSource };
    }
  }

  function listTasksForProjects(projectPaths: string[]): Record<string, ReturnType<typeof listTasks>> {
    return Object.fromEntries(projectPaths.map((projectPath) => [projectPath, listTasks(projectPath)]));
  }

  return { listTasks, listTasksForProjects, closeWatches };
}
