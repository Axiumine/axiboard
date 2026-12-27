// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whose tasks read_tasks and run_task may touch: only the root and the attached
// folders of a project, the caller's own unless the user lets sessions read
// every project.

import path from 'node:path';
import { fieldsOf, isList } from '../../common/unknown-values';
import type { Caller } from '../session-control-read';
import type { Project, ProjectFolder } from '../session-control-types';
import type { ManageSources } from './manage-types';
import type { ReadScope } from './read-scope';
import { NOT_YOURS } from './session-changes';

export interface TaskFoldersDeps {
  app: Pick<ManageSources, 'ask'>;
  projects: { listProjects(): Project[]; listProjectFolders(projectId: string): ProjectFolder[] };
  reads: { projectOfSession(id: string): Project | null | undefined };
  scope: Pick<ReadScope, 'mayLookInto'>;
  refuse: (message: string) => never;
}

/** Where the tasks a call names are looked for. */
export interface TaskPlace {
  project?: string;
  folder?: string;
  label?: string;
}

export interface InFolders {
  project: Project;
  folders: string[];
}

/** A task as list-project-tasks gives it, as far as it is read here. */
export interface ListedTask {
  label: string;
  type: string;
  run: { state: string; exitCode?: number | null } | null;
}

const isTasks = (value: unknown): value is ListedTask[] => isList(value);
const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function createTaskFolders({ app, projects, reads, scope, refuse }: TaskFoldersDeps) {
  const foldersOf = (project: Project): string[] => [project.root, ...projects.listProjectFolders(project.id).map((own) => own.path)];

  /** The project of a folder, which must be one of its own; the caller's project when two have it. */
  function owning(callerId: string, given: string): InFolders {
    const wanted = path.resolve(given);
    const owners = projects.listProjects().filter((project) => foldersOf(project).some((folder) => path.resolve(folder) === wanted));
    const own = reads.projectOfSession(callerId)?.id;
    const project = owners.find((row) => row.id === own) ?? owners.at(0) ?? refuse('Tasks can only be used in the root or an attached folder of a project.');
    return { project, folders: foldersOf(project).filter((folder) => path.resolve(folder) === wanted) };
  }

  function named(callerId: string, given: string | undefined): Project {
    if (given === undefined) return reads.projectOfSession(callerId) ?? refuse('This session is not in a project: name one with "project".');
    const rows = projects.listProjects();
    return rows.find((row) => row.id === given) ?? rows.find((row) => sameName(row.name, given)) ?? refuse(`No project named "${given}".`);
  }

  /** The folders a call is about, in a project the caller may look into. */
  function within(caller: Caller, { project: given, folder }: TaskPlace): InFolders {
    const found = folder === undefined ? null : owning(caller.id, folder);
    const project = found?.project ?? named(caller.id, given);
    if (found && given !== undefined && named(caller.id, given).id !== project.id) refuse(`The folder ${folder} is not in that project.`);
    if (!scope.mayLookInto(caller.id, project.id)) refuse(NOT_YOURS);
    return { project, folders: found?.folders ?? foldersOf(project) };
  }

  /** The tasks of one folder, or why its tasks.json cannot be read. */
  async function list(folder: string): Promise<{ tasks: ListedTask[]; error?: string }> {
    const answer = fieldsOf(await app.ask('list-project-tasks', folder));
    const tasks = isTasks(answer.tasks) ? answer.tasks : [];
    return typeof answer.error === 'string' && answer.error ? { tasks, error: answer.error } : { tasks };
  }

  /** The one folder of the call that has a task with this label. */
  async function folderOf(caller: Caller, place: TaskPlace, label: string): Promise<InFolders & { folder: string }> {
    const found = within(caller, place);
    const having: string[] = [];
    for (const folder of found.folders) {
      const { tasks, error } = await list(folder);
      if (error && found.folders.length === 1) refuse(error);
      if (tasks.some((task) => task.label === label)) having.push(folder);
    }
    if (having.length > 1) refuse(`Several folders have a task "${label}": name one with "folder": ${having.join(', ')}`);
    return { ...found, folder: having[0] ?? refuse(`There is no task "${label}" there. read_tasks without "label" lists them.`) };
  }

  return { within, list, folderOf };
}

export type TaskFolders = ReturnType<typeof createTaskFolders>;
