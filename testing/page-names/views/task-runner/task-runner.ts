// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/task-runner/task-runner.ts (the classic task-runner.js's names), for the tests that drive a
// page by them (testing/page-names/README.md): activeTaskView and openTaskPopover as accessors over the module's
// variables, and the functions and tables.
import {
  applyTaskRun,
  closeTaskPopover,
  createProjectTaskButton,
  createTaskLogView,
  dismissTaskPopover,
  findProject,
  fitTaskLog,
  hydrateProjectTasks,
  leaveTaskLogView,
  renderTaskPopover,
  restartProjectTask,
  restoreActiveTaskView,
  runProjectTask,
  runningTaskCount,
  showTaskLog,
  showTaskPopover,
  taskLogViews,
  taskRunnerPageVariables,
  taskStateText,
  taskViewKey,
  tasksByPath,
  updateProjectTaskButtons,
  updateTaskButton,
  updateTaskHeader,
} from '../../../../src/renderer/views/task-runner/task-runner';
import { pageWindow, publishAccessor, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function installTaskRunner(target: Target = pageWindow()): void {
  publishValues(target, { taskLogViews });
  for (const [name, variable] of Object.entries(taskRunnerPageVariables)) publishAccessor(target, name, variable.get, variable.set as (value: never) => void);
  publishValues(target, {
    tasksByPath,
    taskViewKey,
    findProject,
    hydrateProjectTasks,
    runningTaskCount,
    createProjectTaskButton,
    updateTaskButton,
    updateProjectTaskButtons,
    closeTaskPopover,
    taskStateText,
    renderTaskPopover,
    showTaskPopover,
    dismissTaskPopover,
    createTaskLogView,
    fitTaskLog,
    updateTaskHeader,
    showTaskLog,
    leaveTaskLogView,
    runProjectTask,
    restartProjectTask,
    applyTaskRun,
    restoreActiveTaskView,
  });
}
