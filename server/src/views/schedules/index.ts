// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { EditScheduleView } from './edit-view';
import { SchedulesView } from './list-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'schedules.project', title: 'Schedules', scope: 'project', component: SchedulesView, needs: 'list-schedules' },
  { id: 'schedules.all', title: 'Scheduled tasks', scope: 'app', component: SchedulesView, needs: 'list-schedules' },
  { hidden: true, id: 'schedules.edit-project', title: 'Schedule', scope: 'project', component: EditScheduleView, needs: 'create-schedule' },
  { hidden: true, id: 'schedules.edit', title: 'Schedule', scope: 'app', component: EditScheduleView, needs: 'create-schedule' },
];
