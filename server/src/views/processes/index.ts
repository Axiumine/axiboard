// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ProcessesView } from './processes-view';
import { ProjectDiskView } from './project-disk-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'processes.processes', title: 'Task Manager', scope: 'app', component: ProcessesView, needs: 'get-process-usage' },
  { id: 'processes.disk', title: 'Disk usage', scope: 'project', component: ProjectDiskView, needs: 'get-project-disk-usage' },
];
