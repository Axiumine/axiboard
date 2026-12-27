// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What fs-watchers.test.js and fs-watchers-real-watch.test.js share.

const srcPaths = require('../../testing/paths');
const fileWatch = require(srcPaths.file('src/main/app/file-watch.ts'));

/** fs.watch, and the timers, as the code sees them: every watcher and timer is kept for the test to fire. */
function fakeWorld({ existing = [], failing = [] } = {}) {
  const watchers = [];
  const timers = [];
  const calls = [];
  const fs = {
    existsSync: (target) => existing.includes(target),
    watch(target, ...rest) {
      if (failing.includes(target)) throw new Error(`EACCES: ${target}`);
      const listener = rest.at(-1);
      const watcher = {
        target,
        options: rest.length > 1 ? { ...rest[0] } : null,
        listener,
        closed: 0,
        errorHandlers: [],
        on(name, fn) {
          if (name === 'error') watcher.errorHandlers.push(fn);
          return watcher;
        },
        close() {
          watcher.closed++;
        },
      };
      watchers.push(watcher);
      return watcher;
    },
  };
  const setTimeout = (fn, ms) => {
    const timer = { fn, ms, cleared: false };
    timers.push(timer);
    return timer;
  };
  const clearTimeout = (timer) => {
    if (timer) timer.cleared = true;
  };
  /** Run the timers that are due and not cleared, once each. */
  const fire = () => {
    const due = timers.splice(0).filter((timer) => !timer.cleared);
    for (const timer of due) timer.fn();
    return due.map((timer) => timer.ms);
  };
  return { fs, setTimeout, clearTimeout, watchers, timers, calls, fire };
}

module.exports = { fileWatch, fakeWorld };
