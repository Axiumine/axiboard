// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Task Manager's numbers: the processes' CPU and memory (one measurement
// serves the window, a Task Manager window and a phone refreshing together,
// and for a moment after), and how much disk each project takes
// (disk-usage.js). Moved from main.js unchanged, with processUsage, which only
// get-process-usage used; register() is called where main.js registered the
// handlers, and main.js's state is read through `get` when a page asks.

import type { IpcMainLike } from './handler-types';

export interface ProcessUsageDeps {
  measureProcessUsage(): Promise<unknown>;
  diskUsage: { get(options: { force: boolean }): unknown; children(dir: unknown, options: { force: boolean; limit: unknown }): Promise<unknown> };
}

interface Measurement {
  pending: boolean;
  at: number;
  promise: Promise<unknown> | null;
}

const JUST_NOW_MS = 1500;

export function register(ipcMain: IpcMainLike, get: () => ProcessUsageDeps): void {
  // The window, a Task Manager window and a phone may all be refreshing: one
  // measurement serves the requests that arrive while it runs, and for a moment after.
  let processUsage: Measurement | null = null;
  // Who can do with an older one says how old (overview/readers/project.ts), and does not make the computer measure again.
  ipcMain.handle('get-process-usage', (_event: unknown, maxAge: unknown) => {
    const most = typeof maxAge === 'number' ? maxAge : JUST_NOW_MS;
    if (processUsage && (processUsage.pending || Date.now() - processUsage.at < most)) return processUsage.promise;
    const current: Measurement = { pending: true, at: 0, promise: null };
    current.promise = get()
      .measureProcessUsage()
      .finally(() => {
        current.pending = false;
        current.at = Date.now();
      });
    processUsage = current;
    return current.promise;
  });
  // How much disk each project takes with its attached folders (disk-usage.js):
  // measured in the background, kept for half an hour; the Task Manager's disk
  // ring asks while it is open, "Measure again" forces a new measurement, and a folder opens to its ten largest entries, or as many as asked.
  ipcMain.handle('get-project-disk-usage', (_event: unknown, force: unknown) => get().diskUsage.get({ force: force === true }));
  ipcMain.handle('get-disk-folder-children', (_event: unknown, dir: unknown, force: unknown, limit: unknown) => get().diskUsage.children(dir, { force: force === true, limit }));
}
