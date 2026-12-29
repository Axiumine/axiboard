// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tasks of a project: run, stop and restart them, and open the output of one.
import { useEffect, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, State } from '../../ui/kit';
import { createKept } from '../files/kept';
import { readTasks, runMethod, taskCommand, taskItems, taskRow, type FolderTasks, type TaskItem, type TaskMethod } from './tasks-data';
import { projectOf } from '../../ui/target';

interface Actions {
  readonly open: (item: TaskItem) => void;
  readonly send: (method: TaskMethod, item: TaskItem) => void;
}

function keysOf(item: TaskItem, { send }: Actions): KeyBinding[] {
  const keys: KeyBinding[] = [{ key: 'shift+x', label: 'stop all', run: () => send('stop-all-tasks', item) }];
  if (!('task' in item)) return keys;
  const { task } = item;
  const run = task.run;
  if (task.supported !== false) keys.push({ key: 'r', label: run?.running ? 'restart' : 'run', run: () => send(runMethod(run), item) });
  if (run?.running) keys.push({ key: 'x', label: 'stop', run: () => send('stop-task', item) });
  return keys;
}

function useActions(projectId: string, reload: () => void): Actions {
  const { link, dialogs, navigation } = useShell();
  return {
    send: (method, item) => void taskCommand({ link, dialogs }, method, { folder: item.folder, ...('task' in item ? { label: item.task.label } : {}) }).then(reload),
    open: (item) => {
      if (!('task' in item)) return;
      const { label, run, supported } = item.task;
      if (run) navigation.open('tasks.log', { projectId, folder: item.folder, focusOn: { label } });
      else if (supported !== false) void taskCommand({ link, dialogs }, 'start-task', { folder: item.folder, label }).then(reload);
    },
  };
}

const useKeptRow = createKept<string | null>();

function Tasks({ folders, projectId, focused, reload }: Readonly<{ folders: FolderTasks[]; projectId: string; focused: boolean; reload: () => void }>): ReactNode {
  const [selected, keep] = useKeptRow(projectId, () => null);
  const setSelected = (row: string): void => keep(() => row);
  const items = taskItems(folders);
  const current = items.find((item) => item.key === selected) ?? items[0];
  const actions = useActions(projectId, reload);
  // The keys are those of the row the cursor is on.
  const ofCurrent = items.filter((item) => item === current).flatMap((item) => keysOf(item, actions));
  useKeys(focused, [...ofCurrent, { key: 'shift+r', run: reload }]);
  return <List items={items} keyOf={(item) => item.key} row={taskRow} selected={selected} onSelect={(item) => setSelected(item.key)} onOpen={actions.open} focused={focused} filterable />;
}

export function TasksView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const tasks = useLoaded(projectId, (link) => readTasks(link, projectId), ['task-state-changed', 'projects-changed']);
  const { reload } = tasks;
  // tasks.json may have changed while the user was elsewhere.
  useEffect(() => {
    if (focused) reload();
  }, [focused, reload]);
  return <State of={tasks}>{(folders) => <Tasks folders={folders} projectId={projectId} focused={focused} reload={reload} />}</State>;
}
