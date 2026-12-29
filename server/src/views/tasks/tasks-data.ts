// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project (.vscode/tasks.json of each of its folders) as rows, and what can be done to one.
import type { ProjectTask, TaskRun } from '@axiboard/shared/remote/dto-actions';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { runStateLabel } from '@axiboard/shared/task-output';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Dialogs } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { ListRow } from '../../ui/list';
import { isRecord } from '../../ui/record';
import { readProject } from '../files/project';

export interface FolderTasks {
  readonly folder: string;
  readonly tasks: readonly ProjectTask[];
  readonly error: string | null;
  readonly hasTaskFile: boolean;
}

export type TaskItem = { readonly key: string; readonly folder: string; readonly note: string } | { readonly key: string; readonly folder: string; readonly task: ProjectTask };

async function folderTasks(link: Link, folder: string): Promise<FolderTasks> {
  try {
    const listing = await link.request('list-project-tasks', folder);
    return { folder, tasks: listing.tasks, error: listing.error, hasTaskFile: listing.hasTaskFile };
  } catch (error) {
    return { folder, tasks: [], error: messageOf(error), hasTaskFile: false };
  }
}

export async function readTasks(link: Link, projectId: string): Promise<FolderTasks[]> {
  const project = await readProject(link, projectId);
  const folders = [...new Set([project.root, ...project.folders.map((folder) => folder.path)])];
  return Promise.all(folders.map((folder) => folderTasks(link, folder)));
}

function noteOf({ error, tasks, hasTaskFile }: FolderTasks): string {
  if (error) return error;
  if (tasks.length) return '';
  return hasTaskFile ? 'No tasks are configured in .vscode/tasks.json.' : 'Create a .vscode/tasks.json to get started.';
}

/** Each folder's name, with what is wrong or missing, then its tasks. */
export function taskItems(folders: readonly FolderTasks[]): TaskItem[] {
  return folders.flatMap((one) => [{ key: one.folder, folder: one.folder, note: noteOf(one) }, ...one.tasks.map((task) => ({ key: `${one.folder}\n${task.label}`, folder: one.folder, task }))]);
}

function markOf({ run }: ProjectTask): Pick<ListRow, 'mark' | 'tone'> {
  if (run?.running) return { mark: '▶', tone: 'ok' };
  if (run?.state === 'failed') return { mark: '✗', tone: 'danger' };
  return run ? { mark: '■', tone: 'muted' } : { mark: ' ' };
}

export function taskRow(item: TaskItem): ListRow {
  if (!('task' in item)) return { title: shortProjectPath(item.folder), detail: item.note, tone: 'accent' };
  const { task } = item;
  const state = task.run ? runStateLabel(task.run) : '';
  const detail = task.error || task.detail || (task.type === 'compound' ? 'Compound task' : task.type);
  return { title: task.label, detail: [state, detail].filter(Boolean).join(' · '), indent: 2, ...markOf(task) };
}

export type TaskMethod = 'start-task' | 'stop-task' | 'restart-task' | 'stop-all-tasks';

/** Run, Retry or Restart: a task that ran before is restarted. */
export const runMethod = (run: TaskRun | null | undefined): TaskMethod => (run ? 'restart-task' : 'start-task');

export async function taskCommand(host: { link: Link; dialogs: Dialogs }, method: TaskMethod, at: { folder: string; label?: string }): Promise<void> {
  try {
    const answer: unknown = await (method === 'stop-all-tasks' ? host.link.request(method, at.folder) : host.link.request(method, at.folder, String(at.label)));
    // A task that runs has started, whatever else the answer says.
    if (isRecord(answer) && typeof answer.error === 'string' && answer.error && !answer.running) host.dialogs.notice(answer.error, 'error');
  } catch (error) {
    host.dialogs.notice(messageOf(error), 'error');
  }
}

/** Types a line into a running task. */
export async function sendLine(host: { link: Link; dialogs: Dialogs }, at: { folder: string; label: string }): Promise<void> {
  const line = await host.dialogs.prompt({ title: 'Send input', label: at.label });
  if (line === null) return;
  await act(host.link, 'task-input', at.folder, at.label, `${line}\r`).catch((error: unknown) => host.dialogs.notice(messageOf(error), 'error'));
}
