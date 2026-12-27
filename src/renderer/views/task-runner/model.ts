// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the task runner knows of a project's tasks and their runs (the shapes
// the main process sends: list-project-tasks, task-state-changed, get-task-run),
// and the two pure helpers over them.

/** A task's run, as the main process reports it. */
export interface TaskRun {
  projectPath?: string;
  label?: string;
  state?: string;
  running?: boolean;
  exitCode?: number | null;
  error?: string | null;
  output?: string;
}

/** Where a task's file is, when it comes from a parent folder. */
export interface TaskSource {
  inherited?: boolean;
  parentPath?: string;
  filePath?: string;
}

/** One task of a project's .vscode/tasks.json, with its run. */
export interface ProjectTask {
  label: string;
  type?: string;
  detail?: string;
  error?: string | null;
  supported?: boolean;
  projectPath?: string;
  groupLabel?: string | null;
  taskSource?: TaskSource;
  run?: TaskRun | null;
}

/** A project (or a folder, or a union of folders) with its tasks. */
export interface TaskProject {
  projectPath: string;
  projectPaths?: string[] | null;
  id?: string | null;
  tasks?: ProjectTask[];
  taskError?: string | null;
  hasTaskFile?: boolean;
}

/** What the task api lists for one folder. */
export interface TaskListing {
  tasks?: ProjectTask[];
  error?: string | null;
  hasTaskFile?: boolean;
}

/** The text of a task's state column. */
export function taskStateText(run: TaskRun | null | undefined): string {
  if (!run) return '';
  if (run.state === 'running') return 'Running';
  if (run.state === 'failed') return run.exitCode == null ? 'Failed' : `Failed (${run.exitCode})`;
  if (run.state === 'exited') return run.exitCode == null ? 'Finished' : `Exited ${run.exitCode}`;
  if (run.state === 'stopped') return 'Stopped';
  return '';
}

/** How many of a project's tasks are running. */
export function runningTaskCount(project: TaskProject | null | undefined): number {
  return (project?.tasks || []).filter((task) => task.run?.running).length;
}
