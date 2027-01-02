// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scheduled tasks: the list, a schedule made, changed or deleted, what a
// schedule would start, and what its check would say. The tick that fires them is app/schedule-clock.ts.
// Moved from main.js unchanged; register() is called where
// main.js registered the handlers, and main.js's state is read through `get`
// when a page asks.

import type { IpcMainLike, Wrappers } from './handler-types';

export interface SchedulesDeps {
  projects: {
    listSchedules(): unknown;
    createSchedule(spec: unknown): unknown;
    updateSchedule(id: unknown, patch: unknown): unknown;
    deleteSchedule(id: unknown): unknown;
    resolveScheduleLaunch(id: unknown): unknown;
    resolveScheduleContext(spec: unknown): unknown;
  };
  /** "Test check" of the task dialog (app/schedule-wiring.ts). The desktop only: it runs a command. */
  testCheck(spec: unknown): unknown;
}

export function register(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, get: () => SchedulesDeps): void {
  ipcMain.handle(
    'list-schedules',
    guarded(() => get().projects.listSchedules()),
  );
  ipcMain.handle(
    'create-schedule',
    guarded((spec: unknown) => get().projects.createSchedule(spec || {})),
  );
  ipcMain.handle(
    'update-schedule',
    guarded((id: unknown, patch: unknown) => get().projects.updateSchedule(id, patch || {})),
  );
  ipcMain.handle(
    'delete-schedule',
    guarded((id: unknown) => get().projects.deleteSchedule(id)),
  );
  ipcMain.handle(
    'resolve-schedule-launch',
    guarded((id: unknown) => get().projects.resolveScheduleLaunch(id)),
  );
  ipcMain.handle(
    'get-schedule-context',
    guarded((spec: unknown) => get().projects.resolveScheduleContext(spec || {})),
  );
  ipcMain.handle(
    'test-schedule-check',
    guarded((spec: unknown) => get().testCheck(spec)),
  );
}
