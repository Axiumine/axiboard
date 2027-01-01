// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { TaskLogView } from './task-log-view';
import { TasksView } from './tasks-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'tasks.list', title: 'Tasks', scope: 'project', component: TasksView, needs: 'list-project-tasks' },
  { hidden: true, id: 'tasks.log', title: 'Task output', scope: 'project', component: TaskLogView, needs: 'get-task-run' },
  // Of a folder that is in no project, as the desktop's task button of such a folder.
  { hidden: true, id: 'tasks.folder', title: 'Tasks', scope: 'app', component: TasksView, needs: 'list-project-tasks' },
  { hidden: true, id: 'tasks.folder-log', title: 'Task output', scope: 'app', component: TaskLogView, needs: 'get-task-run' },
];
