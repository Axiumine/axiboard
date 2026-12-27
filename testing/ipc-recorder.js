// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An ipcMain that only records what a src/main/ipc/<domain>.ts module registers,
// so a test calls the handler of a channel as the renderer would (the event
// first), and sees what it answers. `guarded` and `guardedEvent` are the
// wrappers main.ts hands to a module: here they only pass the call through.
'use strict';

/** @typedef {import('./vm').Fn} Fn */

/**
 * The wrappers of main.ts's guarded()/guardedEvent(), reduced to the handler
 * itself: guarded drops the event, guardedEvent keeps it.
 */
const wrappers = {
  guarded:
    (/** @type {Fn} */ fn) =>
    (/** @type {unknown} */ _event, /** @type {unknown[]} */ ...args) =>
      fn(...args),
  guardedEvent:
    (/** @type {Fn} */ fn) =>
    (/** @type {unknown} */ event, /** @type {unknown[]} */ ...args) =>
      fn(event, ...args),
};

/** A recording ipcMain: `invoke(channel, ...args)` runs a handle() handler, `send` an on() one. */
function recorder() {
  /** @type {Map<string, Fn>} */
  const handlers = new Map();
  /** @type {Map<string, Fn>} */
  const listeners = new Map();
  const ipcMain = {
    handle: (/** @type {string} */ channel, /** @type {Fn} */ fn) => {
      handlers.set(channel, fn);
    },
    on: (/** @type {string} */ channel, /** @type {Fn} */ fn) => {
      listeners.set(channel, fn);
    },
  };
  const must = (/** @type {Map<string, Fn>} */ map, /** @type {string} */ channel) => {
    const fn = map.get(channel);
    if (!fn) throw new Error(`no handler for ${channel}`);
    return fn;
  };
  return {
    ipcMain,
    handlers,
    listeners,
    /** Runs the handle() handler of `channel` with an empty event. */
    invoke: (/** @type {string} */ channel, /** @type {unknown[]} */ ...args) => must(handlers, channel)({}, ...args),
    /** Runs it with a given event (a sender, for the handlers that read it). */
    invokeWith: (/** @type {string} */ channel, /** @type {unknown} */ event, /** @type {unknown[]} */ ...args) => must(handlers, channel)(event, ...args),
    /** Runs the on() listener of `channel` with an empty event. */
    send: (/** @type {string} */ channel, /** @type {unknown[]} */ ...args) => must(listeners, channel)({}, ...args),
    sendWith: (/** @type {string} */ channel, /** @type {unknown} */ event, /** @type {unknown[]} */ ...args) => must(listeners, channel)(event, ...args),
  };
}

module.exports = { recorder, wrappers };
