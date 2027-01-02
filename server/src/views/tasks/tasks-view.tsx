// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project, of a worktree or of a folder: run, stop and restart them, and open the output of one.
import { useEffect, type ReactNode } from 'react';
import type { KeyBinding, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State } from '../../ui/kit';
import { createKept } from '../files/kept';
import { readTasks, runCall, stopCall, taskCommand, taskItems, taskRow, type FolderTasks, type TaskCall, type TaskItem } from './tasks-data';

type Task = Extract<TaskItem, { readonly task: unknown }>;

const isTask = (item: TaskItem): item is Task => 'task' in item;

interface Actions {
  readonly open: (item: Task) => void;
  readonly send: (call: TaskCall) => void;
}

const isRunning = (folder: FolderTasks): boolean => folder.tasks.some((task) => task.run?.running);

function verbOf({ task }: Task): string {
  if (task.run?.running) return 'restart';
  return task.run?.state === 'failed' ? 'retry' : 'run';
}

function taskKeys(item: Task, { send }: Actions): KeyBinding[] {
  const { task, folder } = item;
  const at = { folder, label: task.label };
  const run = task.run;
  const keys: KeyBinding[] = [];
  if (task.supported !== false) keys.push({ key: 'r', label: verbOf(item), run: () => send(runCall(at, run)) });
  if (run?.running) keys.push({ key: 'x', label: 'stop', run: () => send(stopCall(at, run)) });
  return keys;
}

/** "Stop all" is of every folder listed, and there only while something runs, as in the desktop's task menu. */
function stopAll(folders: readonly FolderTasks[], { send }: Actions): KeyBinding[] {
  const running = folders.filter(isRunning);
  const run = (): void => {
    for (const { folder } of running) send({ method: 'stop-all-tasks', folder });
  };
  return running.length ? [{ key: 'shift+x', label: 'stop all', run }] : [];
}

function useActions(projectId: string | undefined, reload: () => void): Actions {
  const { link, dialogs, navigation } = useShell();
  const send = (call: TaskCall): void => void taskCommand({ link, dialogs }, call).then(reload);
  return {
    send,
    open: (item) => {
      const { folder } = item;
      const { label, run, supported } = item.task;
      const focusOn = { label };
      if (run && projectId !== undefined) navigation.open('tasks.log', { projectId, folder, focusOn });
      else if (run) navigation.open('tasks.folder-log', { folder, focusOn });
      else if (supported !== false) send({ method: 'start-task', folder, label });
    },
  };
}

const useKeptRow = createKept<string | null>();

interface TasksProps {
  readonly folders: FolderTasks[];
  readonly target: ViewTarget;
  readonly focused: boolean;
  readonly reload: () => void;
}

const keyOfTarget = ({ projectId, folder }: ViewTarget): string => `${projectId ?? ''}\n${folder ?? ''}`;

function Tasks({ folders, target, focused, reload }: Readonly<TasksProps>): ReactNode {
  const [selected, keep] = useKeptRow(keyOfTarget(target), () => null);
  const setSelected = (row: string): void => keep(() => row);
  const items = taskItems(folders);
  const current = items.find((item) => item.key === selected) ?? items[0];
  const actions = useActions(target.projectId, reload);
  const tasks = items.filter(isTask);
  // The keys are those of the row the cursor is on.
  const ofCurrent = tasks.flatMap((item) => (item === current ? taskKeys(item, actions) : []));
  // A folder's line takes no cursor: what is opened is a task.
  const open = (item: TaskItem): void => {
    for (const task of tasks.filter((one) => one === item)) actions.open(task);
  };
  useKeys(focused, [...ofCurrent, ...stopAll(folders, actions), { key: 'shift+r', run: reload }]);
  return <List items={items} keyOf={(item) => item.key} row={taskRow} selected={selected} onSelect={(item) => setSelected(item.key)} onOpen={open} focused={focused} skips={(item) => !isTask(item)} filterable />;
}

export function TasksView({ target, focused }: ViewProps): ReactNode {
  const tasks = useLoaded(keyOfTarget(target), (link) => readTasks(link, target), ['task-state-changed', 'projects-changed', 'project-tasks-changed']);
  const { reload } = tasks;
  // tasks.json may have changed while the user was elsewhere.
  useEffect(() => {
    if (focused) reload();
  }, [focused, reload]);
  return <State of={tasks}>{(folders) => <Tasks folders={folders} target={target} focused={focused} reload={reload} />}</State>;
}
