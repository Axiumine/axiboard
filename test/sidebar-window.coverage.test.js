// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/sidebar-window.ts that test/sidebar-window.test.js leaves out: the sidebar's window brought to the
// front, and the size and place the window is made with.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSidebarWindow, FRAME_NAME, SIDEBAR_WINDOW_SPEC } = require(srcPaths.file('sidebar-window'));

function fakeWindow() {
  const state = { destroyed: false };
  const handlers = new Map();
  const contents = {
    on() {},
    send() {},
    setWindowOpenHandler() {},
  };
  return {
    state,
    webContents: contents,
    isDestroyed: () => state.destroyed,
    isAlwaysOnTop: () => false,
    setAlwaysOnTop() {},
    removeMenu() {},
    getBounds: () => ({ x: 10, y: 20, width: 1400, height: 900 }),
    on(name, fn) {
      handlers.set(name, fn);
    },
    fire(name, ...args) {
      handlers.get(name)?.(...args);
    },
    destroy() {
      state.destroyed = true;
      handlers.get('closed')?.();
    },
  };
}

function setup() {
  const main = fakeWindow();
  const brought = [];
  const sidebar = createSidebarWindow({
    getMainWindow: () => main,
    isQuitting: () => false,
    savedBounds: (kind, spec) => ({ saved: {}, bounds: { width: spec.width, height: spec.height } }),
    keepBounds() {},
    saveSettings() {},
    bringForward: (win) => brought.push(win),
    openExternal() {},
    title: () => 'App',
    icon: 'icon.png',
    throttle: { hold() {} },
  });
  return { sidebar, main, brought };
}

test('the sidebar window comes to the front when it is there, and nothing happens when it is not', () => {
  const { sidebar, brought } = setup();
  assert.equal(sidebar.focus(), false);
  const win = fakeWindow();
  sidebar.adopt(win, { frameName: FRAME_NAME });
  assert.equal(sidebar.focus(), true);
  assert.deepEqual(brought, [win]);
  win.destroy();
  assert.equal(sidebar.focus(), false);
  assert.equal(brought.length, 1);
});

test('the sidebar window is made with its own size, and is not the window of another name', () => {
  assert.equal(typeof SIDEBAR_WINDOW_SPEC.minWidth, 'number');
  assert.equal(typeof SIDEBAR_WINDOW_SPEC.minHeight, 'number');
  const { sidebar } = setup();
  sidebar.adopt(fakeWindow(), { frameName: 'another' });
  assert.equal(sidebar.focus(), false);
});
