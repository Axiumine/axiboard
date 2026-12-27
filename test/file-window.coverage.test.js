// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What test/file-window.test.js leaves out of src/main/app/file-window.ts: the change sink, a file that is not there,
// a minimized window and the offset of each new window.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const { createFileWindow } = require(srcPaths.file('src/main/app/file-window.ts'));

function setup(existing = (p) => p) {
  const windows = [];
  const options = [];
  const sinks = [];
  const createPageWindow = (kind, spec, opts) => {
    options.push({ kind, spec, opts });
    const win = new EventEmitter();
    Object.assign(win, {
      sent: [],
      restored: 0,
      minimized: false,
      destroyed: false,
      loadFile() {},
      show() {},
      focus() {},
      isDestroyed() {
        return win.destroyed;
      },
      isMinimized() {
        return win.minimized;
      },
      restore() {
        win.restored++;
      },
      webContents: { send: (...args) => win.sent.push(args) },
    });
    windows.push(win);
    return win;
  };
  const { openFileWindow, viewerFileWindows } = createFileWindow(
    { handle() {} },
    (sink) => sinks.push(sink),
    () => ({ openedFiles: { existingFilePath: existing }, createPageWindow, path, appPaths: { page: (name) => name } }),
  );
  return { openFileWindow, viewerFileWindows, windows, options, sink: sinks[0] };
}

test('a file that is not there opens nothing', () => {
  const s = setup(() => null);
  assert.equal(s.openFileWindow('/gone.md'), false);
  assert.equal(s.windows.length, 0);
});

test('each new window is a little lower and to the right, titled by its file', () => {
  const s = setup();
  s.openFileWindow('/docs/a.md');
  s.openFileWindow('/docs/b.md');
  assert.deepEqual(
    s.options.map((o) => [o.kind, o.spec.title, o.opts.offset]),
    [
      ['file', 'a.md', 0],
      ['file', 'b.md', 24],
    ],
  );
  assert.equal(s.viewerFileWindows.size, 2);
});

test('a minimized window of the file is restored when the file is opened again', () => {
  const s = setup();
  s.openFileWindow('/docs/a.md');
  s.windows[0].minimized = true;
  assert.equal(s.openFileWindow('/docs/a.md', { reuse: true }), true);
  assert.equal(s.windows[0].restored, 1);
  assert.equal(s.windows.length, 1);
});

test('a destroyed window that has not said it closed does not count as showing the file', () => {
  const s = setup();
  s.openFileWindow('/docs/a.md');
  s.windows[0].destroyed = true;
  s.openFileWindow('/docs/a.md', { reuse: true });
  assert.equal(s.windows.length, 2);
  s.openFileWindow('/docs/b.md', { reuse: true });
  assert.equal(s.windows.length, 3, 'another file: a new window');
});

test('a change of a file reaches the windows that are still there, and nothing else does', () => {
  const s = setup();
  s.openFileWindow('/docs/a.md');
  s.openFileWindow('/docs/b.md');
  s.windows[1].destroyed = true;
  s.sink('file-changed', ['/docs/a.md']);
  s.sink('other-channel', ['x']);
  assert.deepEqual(s.windows[0].sent, [['file-changed', '/docs/a.md']]);
  assert.deepEqual(s.windows[1].sent, []);
});
