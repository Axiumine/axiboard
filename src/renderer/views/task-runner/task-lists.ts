// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of every folder and project, as main lists them, and the run of each (task-runner.ts shows them).
import { app } from '../../app/shell/state';
import type { ProjectTask, TaskListing, TaskProject, TaskRun } from './model';

// Every folder's tasks by path, including folders that only a project knows
// about (attached folders and project roots with no sessions of their own).
// The Projects tab builds its combined task menu from this.
export const tasksByPath = new Map<string, { tasks: ProjectTask[]; error: string | null; hasTaskFile: boolean }>();

export const projectLists = (): TaskProject[][] => [app.cachedProjects, app.cachedAllProjects] as TaskProject[][];

export function findProject(projectPath: string): TaskProject | null {
  for (const projects of projectLists()) {
    const project = projects.find((item) => item.projectPath === projectPath);
    if (project) return project;
  }
  const entry = tasksByPath.get(projectPath);
  if (entry) return { projectPath, tasks: entry.tasks, taskError: entry.error, hasTaskFile: entry.hasTaskFile };
  return null;
}

/** What a listing says of a folder's tasks: none, for a folder that has no answer. */
function listedTasks(answer: TaskListing | undefined): { tasks: ProjectTask[]; error: string | null; hasTaskFile: boolean } {
  const result = answer || { tasks: [], error: null, hasTaskFile: false };
  return { tasks: result.tasks || [], error: result.error || null, hasTaskFile: !!result.hasTaskFile };
}

export async function hydrateProjectTasks(projectLists: TaskProject[][], extraPaths: string[] = []): Promise<void> {
  const projects = projectLists.flat();
  const paths = [...new Set([...projects.map((project) => project.projectPath), ...extraPaths])];
  if (!paths.length) return;
  let results: Record<string, TaskListing | undefined>;
  try {
    results = await window.api.listTasksForProjects(paths);
  } catch {
    return;
  }
  for (const p of paths) tasksByPath.set(p, listedTasks(results[p]));
  for (const project of projects) {
    const { tasks, error, hasTaskFile } = listedTasks(results[project.projectPath]);
    project.tasks = tasks;
    project.taskError = error;
    project.hasTaskFile = hasTaskFile;
  }
}

/** Keeps the run on its task, in every list that has it. */
export function keepTaskRun(run: TaskRun, projectPath: string, label: string): void {
  for (const projects of projectLists()) {
    const project = projects.find((item) => item.projectPath === projectPath);
    const task = project?.tasks?.find((item) => item.label === label);
    if (task) task.run = run;
  }
  const byPath = tasksByPath.get(projectPath)?.tasks.find((item) => item.label === label);
  if (byPath) byPath.run = run;
}
