// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every renderer → main handler, by channel, so another transport can call the
// same functions the window does. install() wraps ipcMain once, before any
// handler is registered; registration itself is unchanged.
//
// No handler reads its event argument, so another transport calls them with
// a null event.

type Handler = (event: unknown, ...args: unknown[]) => unknown;
interface RegisteredHandler {
  kind: 'handle' | 'on';
  fn: Handler;
}
/** The two methods of Electron's ipcMain that install() wraps. */
interface IpcMainLike {
  handle(channel: string, fn: Handler): unknown;
  on(channel: string, fn: Handler): unknown;
}

const handlers = new Map<string, RegisteredHandler>(); // channel → { kind: 'handle' | 'on', fn }

function install(ipcMain: IpcMainLike): void {
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  ipcMain.handle = (channel, fn) => {
    handlers.set(channel, { kind: 'handle', fn });
    return handle(channel, fn);
  };
  ipcMain.on = (channel, fn) => {
    handlers.set(channel, { kind: 'on', fn });
    return on(channel, fn);
  };
}

/** The handler registered for a channel, or null. */
function getHandler(channel: string): RegisteredHandler | null {
  return handlers.get(channel) || null;
}

export { install, getHandler };
export type { Handler, RegisteredHandler, IpcMainLike };
