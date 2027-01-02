// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Scheduled tasks: the list, a schedule made, changed or deleted, what a
// schedule would start, and what its check would say. The tick that fires them is app/schedule-clock.ts.
// Moved from main.js unchanged; register() is called where
// main.js registered the handlers, and main.js's state is read through `get`
// when a page asks.

import { isAppPage, type PageEvent } from './app-page';
import type { IpcMainLike, Wrappers } from './handler-types';

export interface SchedulesDeps {
  projects: {
    listSchedules(): unknown;
    createSchedule(spec: unknown): unknown;
    updateSchedule(id: unknown, patch: unknown): unknown;
    allowScheduleBypass(id: unknown, condition: unknown, allowed: boolean): unknown;
    deleteSchedule(id: unknown): unknown;
    resolveScheduleLaunch(id: unknown): unknown;
    resolveScheduleContext(spec: unknown): unknown;
  };
  /** "Test check" of the task dialog (app/schedule-wiring.ts). The desktop only: it runs a command. */
  testCheck(spec: unknown): unknown;
}

/** A page of Axiboard's, or the interface of Axiboard Server, whose event is of no window. A session and a phone have no event. */
const isUsers = (event: PageEvent | { sender?: undefined } | null | undefined): boolean => !!event && (event.sender === undefined || isAppPage(event));

export function register(ipcMain: IpcMainLike, { guarded, guardedEvent }: Pick<Wrappers, 'guarded' | 'guardedEvent'>, get: () => SchedulesDeps): void {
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
    'allow-schedule-bypass',
    guardedEvent((event: Parameters<typeof isUsers>[0], id: unknown, condition: unknown, allowed: unknown) => (isUsers(event) ? get().projects.allowScheduleBypass(id, condition, allowed === true) : { error: 'Only you can allow Bypass, in the dialog of the task.' })),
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
