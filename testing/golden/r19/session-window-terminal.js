// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The fake xterm of the session window's page (session-window-page.js).

/** The maker of fake terminals that log with `L`. @param {(...parts: unknown[]) => unknown} L */
function fakeTerminalFor(L) {
  /** An xterm with what these files use; writes wait for parse(), as xterm parses later. */
  return (/** @type {string} */ id, /** @type {import('../r18a/types').PageElement} */ textarea, /** @type {{cols?: number, rows?: number}} */ size = {}) => {
    /** @type {import('./types').WindowTerminal['pending']} */
    const pending = [];
    /** @type {((size: import('./types').TermSize) => void)[]} */
    const resized = [];
    /** @type {import('./types').WindowTerminal} */
    const terminal = {
      options: { disableStdin: false },
      cols: size.cols ?? 120,
      rows: size.rows ?? 40,
      textarea,
      pending,
      reset: () => L(`terminal ${id} reset`),
      write: (data, done) => {
        L(`terminal ${id} write ${JSON.stringify(data)}${done ? ' (with callback)' : ''}`);
        pending.push({ data, done });
      },
      focus: () => textarea.focus(),
      /** As xterm 6's: an unchanged size does nothing, a change reaches onResize. */
      resize: (cols, rows) => {
        if (cols === terminal.cols && rows === terminal.rows) return;
        terminal.cols = cols;
        terminal.rows = rows;
        [...resized].forEach((fn) => fn({ cols, rows }));
      },
      onResize: (fn) => {
        resized.push(fn);
        return {
          dispose: () => {
            resized.splice(resized.indexOf(fn), 1);
          },
        };
      },
      resizeListeners: () => resized.length,
      /** xterm has read what was written: the callbacks run. */
      parse: () => {
        while (pending.length) pending.shift()?.done?.();
      },
    };
    return terminal;
  };
}

module.exports = { fakeTerminalFor };
