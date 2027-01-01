// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks (.vscode/tasks.json) of a project's folders, of a worktree or of a folder of no project, as rows, and what
// can be done to one.
import type { ProjectTask, TaskRun } from '@axiboard/shared/remote/dto-actions';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import { failedTaskText, taskStateText } from '@axiboard/shared/task-output';
import type { Link } from '../../link/link';
import type { Dialogs, ViewTarget } from '../../ui/contract';
import { messageOf } from '../../ui/hooks';
import type { ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { isRecord } from '../../ui/record';
import { readProject } from '../files/project';

export interface FolderTasks {
  readonly folder: string;
  readonly tasks: readonly ProjectTask[];
  readonly error: string | null;
  readonly hasTaskFile: boolean;
}

export type TaskItem = { readonly key: string; readonly folder: string; readonly note: string; readonly broken: boolean } | { readonly key: string; readonly folder: string; readonly task: ProjectTask };

async function folderTasks(link: Link, folder: string): Promise<FolderTasks> {
  try {
    const listing = await link.computer('list-project-tasks', folder);
    return { folder, tasks: listing.tasks, error: listing.error, hasTaskFile: listing.hasTaskFile };
  } catch (error) {
    return { folder, tasks: [], error: messageOf(error), hasTaskFile: false };
  }
}

async function projectFolders(link: Link, projectId: string): Promise<string[]> {
  const project = await readProject(link, projectId);
  return [...new Set([project.root, ...project.folders.map((folder) => folder.path)])];
}

/**
 * The folders of the project; the folder the view was opened on alone when it is none of those, as a worktree: its tasks
 * and its "stop all" are its own, as in the desktop's task menu of a worktree.
 */
export async function readTasks(link: Link, { projectId, folder }: Pick<ViewTarget, 'projectId' | 'folder'>): Promise<FolderTasks[]> {
  const folders = projectId === undefined ? [] : await projectFolders(link, projectId);
  const shown = folder === undefined || folders.includes(folder) ? folders : [folder];
  return Promise.all(shown.map((one) => folderTasks(link, one)));
}

function noteOf({ error, tasks, hasTaskFile }: FolderTasks): string {
  if (error) return plainText(error);
  if (tasks.length) return '';
  return hasTaskFile ? 'No tasks are configured in .vscode/tasks.json.' : 'Create a .vscode/tasks.json to get started.';
}

const countOf = (count: number, what: string): string => (count ? `${count} ${what}` : '');

/** A worktree with no tasks file of its own runs its parent project's. */
function inheritedFrom({ tasks }: FolderTasks): string {
  const parent = tasks[0]?.taskSource?.parentPath;
  return parent ? `Inherited from ${plainText(parent.slice(parent.lastIndexOf('/') + 1))}` : '';
}

function headOf(one: FolderTasks): TaskItem {
  const running = one.tasks.filter((task) => task.run?.running).length;
  const failed = one.tasks.filter((task) => task.run?.state === 'failed').length;
  const note = [noteOf(one), countOf(running, 'running'), countOf(failed, 'failed'), inheritedFrom(one)].filter(Boolean).join(' · ');
  return { key: one.folder, folder: one.folder, note, broken: one.error !== null || failed > 0 };
}

/** Each folder's name, with what is wrong, missing or running, then its tasks. */
export function taskItems(folders: readonly FolderTasks[]): TaskItem[] {
  return folders.flatMap((one) => [headOf(one), ...one.tasks.map((task) => ({ key: `${one.folder}\n${task.label}`, folder: one.folder, task }))]);
}

function markOf({ run }: ProjectTask): Pick<ListRow, 'mark' | 'tone'> {
  if (run?.running) return { mark: '▶', tone: 'ok' };
  if (run?.state === 'failed') return { mark: '✗', tone: 'danger' };
  return run ? { mark: '■', tone: 'muted' } : { mark: ' ' };
}

/** Under the task's name: why it failed, or what it is. */
function aboutTask(task: ProjectTask): string | undefined {
  if (task.run?.state === 'failed') return failedTaskText(task.run);
  return task.error || task.detail || (task.type === 'compound' ? 'Compound task' : task.type);
}

export function taskRow(item: TaskItem): ListRow {
  if (!('task' in item)) return { title: plainText(shortProjectPath(item.folder)), detail: item.note, tone: item.broken ? 'danger' : 'accent' };
  const { task } = item;
  const detail = [taskStateText(task.run), aboutTask(task)].filter(Boolean).join(' · ');
  return { title: plainText(task.label), detail: plainText(detail), indent: 2, ...markOf(task) };
}

interface At {
  readonly folder: string;
  readonly label: string;
}

/** What is asked of the engine. `startedAt` names the run on screen: one that took its place is left alone. */
export type TaskCall = ({ readonly method: 'start-task' } & At) | ({ readonly method: 'stop-task' | 'restart-task'; readonly startedAt: number | null } & At) | { readonly method: 'stop-all-tasks'; readonly folder: string };

export const stopCall = (at: At, run: TaskRun): TaskCall => ({ method: 'stop-task', ...at, startedAt: run.startedAt });

/** Run, Retry or Restart: a task that ran before is restarted. */
export function runCall(at: At, run: TaskRun | null | undefined): TaskCall {
  if (!run) return { method: 'start-task', ...at };
  return { method: 'restart-task', ...at, startedAt: run.running ? run.startedAt : null };
}

function sent(link: Link, call: TaskCall): Promise<unknown> {
  if (call.method === 'stop-all-tasks') return link.computer(call.method, call.folder);
  if (call.method === 'start-task') return link.computer(call.method, call.folder, call.label);
  return link.computer(call.method, call.folder, call.label, call.startedAt);
}

export async function taskCommand(host: { link: Link; dialogs: Dialogs }, call: TaskCall): Promise<void> {
  try {
    const answer = await sent(host.link, call);
    // A task that runs has started, whatever else the answer says.
    if (isRecord(answer) && typeof answer.error === 'string' && answer.error && !answer.running) host.dialogs.notice(plainText(answer.error), 'error');
  } catch (error) {
    host.dialogs.notice(messageOf(error), 'error');
  }
}
