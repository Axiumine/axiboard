// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// Stand-ins for what a src/main/ipc/<domain>.ts module is handed when it registers: Electron's ipcMain, main.ts's
// wrappers (guarded, guardedEvent) and a recorder of the calls its handlers make into their dependencies.

/**
 * An ipcMain that keeps what is registered. `invoke` runs a handle() handler as Electron does (the event first);
 * `listeners` holds the on() ones.
 */
function fakeIpc() {
  /** @type {Map<string, (...args: any[]) => any>} */
  const handlers = new Map();
  /** @type {Map<string, (...args: any[]) => any>} */
  const listeners = new Map();
  const ipcMain = {
    handle: (/** @type {string} */ channel, /** @type {(...args: any[]) => any} */ fn) => { handlers.set(channel, fn); },
    on: (/** @type {string} */ channel, /** @type {(...args: any[]) => any} */ fn) => { listeners.set(channel, fn); },
  };
  /**
   * @param {string} channel
   * @param {any[]} args
   */
  const invoke = (channel, ...args) => {
    const handler = handlers.get(channel);
    if (!handler) throw new Error(`no handler for ${channel}`);
    return handler({ sender: { id: 1 } }, ...args);
  };
  return { ipcMain, handlers, listeners, invoke };
}

/** main.ts's wrappers without the logging: the event dropped by guarded, kept by guardedEvent. */
const wrappers = {
  guarded: (/** @type {(...args: any[]) => any} */ fn) => async (/** @type {unknown} */ _event, /** @type {any[]} */ ...args) => fn(...args),
  guardedEvent: (/** @type {(...args: any[]) => any} */ fn) => async (/** @type {unknown} */ event, /** @type {any[]} */ ...args) => fn(event, ...args),
};

/**
 * An object whose methods record each call as [name, args] in `calls` and answer { from: name }.
 * @param {string[]} names
 * @param {Array<[string, unknown[]]>} calls
 */
function recorder(names, calls) {
  /** @type {Record<string, (...args: any[]) => any>} */
  const out = {};
  for (const name of names) out[name] = (...args) => { calls.push([name, args]); return { from: name }; };
  return out;
}

module.exports = { fakeIpc, wrappers, recorder };
