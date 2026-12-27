// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// fs.watch for a test: no watch of the system is taken (a computer has a set number of them, shared by all its programs, and
// may have none left), and the test says what a watch hears, so it waits for nothing.
const { EventEmitter } = require('node:events');
const fs = require('node:fs');

/** @typedef {(event: string, filename: string | null) => void} Listener */

/**
 * @param {import('node:test').TestContext} t
 * @param {{ refuse?: (target: string) => Error | null }} [options] `refuse`: the error of a folder that cannot be watched
 */
function standInWatch(t, { refuse = () => null } = {}) {
  /** @type {{ target: string, listener: Listener, watcher: EventEmitter }[]} */
  const watches = [];
  t.mock.method(fs, 'watch', (/** @type {string} */ target, /** @type {unknown[]} */ ...rest) => {
    const refused = refuse(target);
    if (refused) throw refused;
    const listener = /** @type {Listener} */ (rest.at(-1));
    const watcher = Object.assign(new EventEmitter(), {
      close: () => {
        watches.splice(
          watches.findIndex((one) => one.watcher === watcher),
          1,
        );
      },
    });
    watches.push({ target, listener, watcher });
    return watcher;
  });
  return {
    /** The watches made and not closed yet, in the order they were made. */
    watches,
    /** What the system says of `filename` in the folder `target`, to every watch of it. */
    fire: (/** @type {string} */ target, /** @type {string} */ filename) => {
      const heard = watches.filter((one) => one.target === target);
      if (!heard.length) throw new Error(`nothing watches ${target}`);
      for (const { listener } of heard) listener('change', filename);
    },
  };
}

module.exports = { standInWatch };
