// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes the tool domains' ipc/<domain>.ts modules share: Electron's
// ipcMain as they use it, and the wrappers main.js puts around a handler
// (guarded, guardedEvent), which stay main.js's and are handed in when the
// module registers its handlers.

/** A listener as ipcMain takes it; the event comes first. */
export type Listener = (...args: never[]) => unknown;

/** Electron's ipcMain, as the modules use it (wrapped by ipc-registry.install). */
export interface IpcMainLike {
  handle(channel: string, listener: Listener): unknown;
  on(channel: string, listener: Listener): unknown;
}

/** main.js's guarded(): the event dropped, an error logged and answered as { error }. */
export type Guarded = <A extends unknown[]>(fn: (...args: A) => unknown) => (event: unknown, ...args: A) => Promise<unknown>;

/** main.js's guardedEvent(): guarded, for a handler that needs the window that asked. */
export type GuardedEvent = <E, A extends unknown[]>(fn: (event: E, ...args: A) => unknown) => (event: E, ...args: A) => Promise<unknown>;

/** The wrappers main.js hands to a module when it registers its handlers. */
export interface Wrappers {
  guarded: Guarded;
  guardedEvent: GuardedEvent;
}
