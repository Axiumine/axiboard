// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main-process side of the contract: register the handler of an invoke
// member by its name in API_TABLE, on that member's channel, with its
// arguments typed as WindowApi declares them. Pass ipcMain: ipc-registry has
// already wrapped its handle(), so the remote API sees the handler too.
//   handle(ipcMain, 'readPlan', (_event, filename) => ...)
import { API_TABLE } from './api-table';
import type { TableMemberName } from './api-table';
import type { WindowApi } from './types';

/** The members of the table that are ipcRenderer.invoke calls. */
export type InvokeName = {
  [K in TableMemberName]: (typeof API_TABLE)[K]['kind'] extends 'invoke' ? K : never;
}[TableMemberName];

// Every function is one of these, whatever arguments it names: ipcMain calls it with the ones the page sent.
type Listener = (...args: never) => unknown;

/** What handle() needs of ipcMain. */
export interface HandleTarget {
  handle(channel: string, listener: Listener): unknown;
}

export function handle<K extends InvokeName>(
  ipcMain: HandleTarget,
  name: K,
  listener: (event: unknown, ...args: Parameters<WindowApi[K]>) => unknown,
): void {
  ipcMain.handle(API_TABLE[name].channel, listener);
}
