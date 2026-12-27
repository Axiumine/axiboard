// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/page-windows.ts: the small window every page of its own opens in, its place and pin, over a fake BrowserWindow.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createPageWindows, TOOL_WINDOWS } = require(srcPaths.file('src/main/app/page-windows.ts'));

const SPEC = { title: 'Thing', width: 600, height: 500, minWidth: 300, minHeight: 200, onTop: false };

function setup(initial = {}) {
  const windows = [];
  const saved = { global: initial };
  const calls = { opened: [], track: [], remembered: 0, external: [] };
  class FakeBrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.onTop = null;
      this.shown = 0;
      this.shownInactive = 0;
      this.destroyed = false;
      this.minimized = false;
      this.restored = 0;
      this.focused = 0;
      this.bounds = { x: 5, y: 6, width: 700, height: 650 };
      this.loaded = null;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = (handler) => {
        this.openHandler = handler;
      };
      windows.push(this);
    }
    setAlwaysOnTop(value, level) {
      this.onTop = [value, level];
    }
    setVisibleOnAllWorkspaces(...args) {
      this.everywhere = args;
    }
    show() {
      this.shown += 1;
    }
    showInactive() {
      this.shownInactive += 1;
    }
    isDestroyed() {
      return this.destroyed;
    }
    isMinimized() {
      return this.minimized;
    }
    restore() {
      this.restored += 1;
    }
    focus() {
      this.focused += 1;
    }
    getBounds() {
      return this.bounds;
    }
    loadFile(file) {
      this.loaded = file;
      return Promise.resolve();
    }
  }
  const api = createPageWindows(() => ({
    getSetting: (key) => saved[key],
    setSetting: (key, value) => {
      saved[key] = value;
    },
    appPaths: { page: (name) => `/out/${name}`, preload: () => '/out/preload.js', asset: (...parts) => `/assets/${parts.join('/')}` },
    rememberOpenWindows: () => {
      calls.remembered += 1;
    },
    BrowserWindow: FakeBrowserWindow,
    windowTheme: { options: (background) => ({ backgroundColor: background }), track: (win, background) => calls.track.push([win, background]) },
    shell: {
      openExternal: (url) => {
        calls.external.push(url);
        return url.includes('bad') ? Promise.reject(new Error('no browser')) : Promise.resolve();
      },
    },
    screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }, { workArea: { x: 1920, y: 0, width: 1280, height: 720 } }] },
  }));
  return { api, windows, saved, calls };
}

test('the tool windows are the Task Manager, on top, Stats and the notification centre', () => {
  assert.deepEqual(Object.keys(TOOL_WINDOWS), ['task-manager', 'stats', 'notifications']);
  assert.equal(TOOL_WINDOWS['task-manager'].onTop, true);
  assert.equal(TOOL_WINDOWS.notifications.onTop, false);
  assert.equal(TOOL_WINDOWS.notifications.page, 'notifications.html');
});

test("a kind's settings come from toolWindows, the Task Manager's old key, or nothing", () => {
  const s = setup({ toolWindows: { stats: { width: 1 } }, taskManagerWindow: { width: 2 } });
  assert.deepEqual(s.api.toolWindowSettings('stats'), { width: 1 });
  assert.deepEqual(s.api.toolWindowSettings('task-manager'), { width: 2 }, '1.6.1 kept it under its own key');
  assert.deepEqual(s.api.toolWindowSettings('other'), {});
  assert.deepEqual(setup(null).api.toolWindowSettings('stats'), {});
  assert.deepEqual(setup({}).api.toolWindowSettings('task-manager'), {});
});

test("saving a kind's settings merges them over what is there", () => {
  const s = setup({ toolWindows: { stats: { width: 1, height: 2 }, other: { width: 9 } } });
  s.api.saveToolWindowSettings('stats', { width: 5 });
  assert.deepEqual(s.saved.global.toolWindows, { stats: { width: 5, height: 2 }, other: { width: 9 } });
  const fresh = setup(null);
  fresh.api.saveToolWindowSettings('stats', { onTop: true });
  assert.deepEqual(fresh.saved.global.toolWindows, { stats: { onTop: true } });
});

test('a window opens with the size and place the kind remembers, only if the place is on a screen', () => {
  const s = setup({ toolWindows: { thing: { x: 100, y: 120, width: 800, height: 700 } } });
  const win = s.api.createPageWindow('thing', SPEC, { offset: 24 });
  assert.deepEqual([win.options.x, win.options.y, win.options.width, win.options.height], [124, 144, 800, 700]);
  assert.equal(win.options.icon, '/assets/build/icon.png');
  assert.equal(win.options.webPreferences.preload, '/out/preload.js');
  assert.equal(win.options.webPreferences.webviewTag, false);
  assert.equal(win.options.show, false);
  assert.deepEqual(s.calls.track, [[win, '#111118']]);
  const second = setup({ toolWindows: { thing: { x: 2500, y: 100 } } });
  assert.equal(second.api.createPageWindow('thing', SPEC).options.x, 2500, 'the second screen counts');
  for (const place of [{ x: 9000, y: 0 }, { x: 0, y: 9000 }, { x: -500, y: 0 }, { x: 0, y: -500 }, { x: 5 }, { y: 5 }, {}]) {
    const off = setup({ toolWindows: { thing: place } }).api.createPageWindow('thing', SPEC);
    assert.equal('x' in off.options, false, JSON.stringify(place));
    assert.deepEqual([off.options.width, off.options.height], [600, 500], "the spec's size when none is saved");
  }
});

test("a window put back where it was ignores the offset and the kind's place", () => {
  const s = setup({ toolWindows: { thing: { x: 100, y: 100 } } });
  const win = s.api.createPageWindow('thing', SPEC, { offset: 48, bounds: { x: 300, y: 310, width: 900, height: 800 } });
  assert.deepEqual([win.options.x, win.options.y, win.options.width, win.options.height], [300, 310, 900, 800]);
});

test("a window that stays on top does so by the kind's pin, else by its spec, and the web view only where asked", () => {
  const pinned = setup({ toolWindows: { thing: { onTop: true } } }).api.createPageWindow('thing', SPEC);
  assert.deepEqual(pinned.onTop, [true, 'floating']);
  const unpinned = setup({ toolWindows: { thing: { onTop: false } } }).api.createPageWindow('thing', { ...SPEC, onTop: true });
  assert.equal(unpinned.onTop, null, 'the saved pin wins over the spec');
  const bySpec = setup().api.createPageWindow('thing', { ...SPEC, onTop: true, webview: true });
  assert.deepEqual(bySpec.onTop, [true, 'floating']);
  assert.equal(bySpec.options.webPreferences.webviewTag, true);
  assert.equal(setup().api.createPageWindow('thing', SPEC).onTop, null);
});

test("a panel is above the other apps, on every desktop and in no list of windows; on macOS it is one of the system's", () => {
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  const madeOn = (platform) => {
    Object.defineProperty(process, 'platform', { ...real, value: platform });
    try {
      return setup().api.createPageWindow('thing', { ...SPEC, onTop: true, isPanel: true });
    } finally {
      Object.defineProperty(process, 'platform', real);
    }
  };
  for (const [platform, type] of [
    ['darwin', 'panel'],
    ['linux', undefined],
  ]) {
    const { options, everywhere } = madeOn(platform);
    assert.deepEqual([options.type, options.skipTaskbar, options.minimizable, options.fullscreenable], [type, true, false, false]);
    assert.deepEqual(everywhere, [true, { visibleOnFullScreen: true, skipTransformProcessType: true }]);
  }
  const plain = setup().api.createPageWindow('thing', SPEC);
  assert.deepEqual(['type' in plain.options, 'skipTaskbar' in plain.options, plain.everywhere], [false, false, undefined]);
});

test('a window shows when ready, without the focus when it is opened again at a start', () => {
  const s = setup();
  const normal = s.api.createPageWindow('thing', SPEC);
  normal.emit('ready-to-show');
  assert.deepEqual([normal.shown, normal.shownInactive], [1, 0]);
  const quiet = s.api.createPageWindow('thing', SPEC, { inactive: true });
  quiet.emit('ready-to-show');
  assert.deepEqual([quiet.shown, quiet.shownInactive], [0, 1]);
});

test('links open in the browser, only web ones; the window never navigates away', async () => {
  const s = setup();
  const win = s.api.createPageWindow('thing', SPEC);
  assert.deepEqual(win.openHandler({ url: 'https://example.com/x' }), { action: 'deny' });
  assert.deepEqual(win.openHandler({ url: 'HTTP://example.com/y' }), { action: 'deny' });
  assert.deepEqual(win.openHandler({ url: 'file:///etc/passwd' }), { action: 'deny' });
  assert.deepEqual(win.openHandler({ url: 'https://bad.example/z' }), { action: 'deny' });
  await new Promise(setImmediate);
  assert.deepEqual(s.calls.external, ['https://example.com/x', 'HTTP://example.com/y', 'https://bad.example/z']);
  let prevented = 0;
  win.webContents.emit('will-navigate', {
    preventDefault: () => {
      prevented += 1;
    },
  });
  assert.equal(prevented, 1);
});

test('the place and size are saved half a second after the last move or resize, unless the window is gone or minimized', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup();
  const win = s.api.createPageWindow('thing', SPEC);
  win.emit('resize');
  t.mock.timers.tick(300);
  win.emit('move');
  t.mock.timers.tick(300);
  assert.deepEqual(s.saved.global, {}, 'the second event postponed the save');
  t.mock.timers.tick(200);
  assert.deepEqual(s.saved.global.toolWindows.thing, { x: 5, y: 6, width: 700, height: 650 });
  win.minimized = true;
  s.saved.global = { toolWindows: {} };
  win.emit('move');
  t.mock.timers.tick(500);
  assert.deepEqual(s.saved.global, { toolWindows: {} });
  win.minimized = false;
  win.destroyed = true;
  win.emit('move');
  t.mock.timers.tick(500);
  assert.deepEqual(s.saved.global, { toolWindows: {} });
  win.destroyed = false;
  win.emit('move');
  win.emit('closed');
  t.mock.timers.tick(500);
  assert.deepEqual(s.saved.global, { toolWindows: {} }, 'closing cancels the save');
});

test('a tool window opens once, comes forward when asked again, and is made again after it closes', () => {
  const s = setup();
  s.api.openToolWindow('nope');
  assert.deepEqual(s.windows, []);
  s.api.openToolWindow('stats', { bounds: { x: 1, y: 2 }, inactive: true });
  const [stats] = s.windows;
  assert.equal(stats.loaded, '/out/stats.html');
  assert.equal(s.calls.remembered, 1);
  stats.minimized = true;
  s.api.openToolWindow('stats');
  assert.deepEqual([s.windows.length, stats.restored, stats.shown, stats.focused], [1, 1, 1, 1]);
  stats.minimized = false;
  s.api.openToolWindow('stats');
  assert.deepEqual([stats.restored, stats.shown, stats.focused], [1, 2, 2]);
  stats.destroyed = true;
  s.api.openToolWindow('stats');
  assert.equal(s.windows.length, 2);
  const [, again] = s.windows;
  stats.emit('closed');
  assert.equal(s.api.toolWindows.get('stats'), again, 'the closed one was already replaced: its entry stays');
  again.emit('closed');
  assert.equal(s.api.toolWindows.has('stats'), false);
  assert.equal(s.calls.remembered, 4);
});
