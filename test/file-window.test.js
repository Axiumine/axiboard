// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Any file in a window of its own (src/main/app/file-window.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');

const { createFileWindow } = require(srcPaths.file('src/main/app/file-window'));

/** A file window over fakes: every path exists. */
function setup() {
  const windows = [];
  const createPageWindow = () => {
    const win = new EventEmitter();
    Object.assign(win, {
      shown: 0,
      focused: 0,
      loaded: null,
      destroyed: false,
      loadFile(file, options) {
        win.loaded = options.query.file;
      },
      show() {
        win.shown++;
      },
      focus() {
        win.focused++;
      },
      isDestroyed() {
        return win.destroyed;
      },
      isMinimized() {
        return false;
      },
      restore() {},
    });
    windows.push(win);
    return win;
  };
  const handlers = new Map();
  const { openFileWindow } = createFileWindow(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    () => {},
    () => ({ openedFiles: { existingFilePath: (p) => p }, createPageWindow, path, appPaths: { page: (name) => `/out/${name}` } }),
  );
  return { openFileWindow, windows, handlers };
}

test('a file already in a window comes forward when reuse is asked', () => {
  const { openFileWindow, windows } = setup();
  assert.equal(openFileWindow('/docs/a.md', { reuse: true }), true);
  assert.equal(openFileWindow('/docs/a.md', { reuse: true }), true);
  assert.equal(windows.length, 1);
  assert.equal(windows[0].shown, 1);
  assert.equal(windows[0].focused, 1);
});

test('without reuse a file opens in a new window as before', () => {
  const { openFileWindow, windows, handlers } = setup();
  openFileWindow('/docs/a.md');
  handlers.get('open-file-window')(null, '/docs/a.md');
  assert.equal(windows.length, 2);
  assert.deepEqual(
    windows.map((w) => w.loaded),
    ['/docs/a.md', '/docs/a.md'],
  );
});

test('a closed window is not brought forward again', () => {
  const { openFileWindow, windows } = setup();
  openFileWindow('/docs/a.md', { reuse: true });
  windows[0].destroyed = true;
  windows[0].emit('closed');
  openFileWindow('/docs/a.md', { reuse: true });
  assert.equal(windows.length, 2);
});
