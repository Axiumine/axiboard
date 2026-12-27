// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's main window: how it is made, what its page may do, how it keeps its
// place, and what closing it does. Run by test/main-process-window.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const seedGlobal = (/** @type {object} */ value) => () => db().setSetting('global', value);
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html'))),
    'the main window',
  );
const key = (/** @type {Record<string, unknown>} */ extra) => ({ type: 'keyDown', ...extra });
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
/** An event whose preventDefault is noted. */
const preventable = () => {
  const event = {
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  return event;
};

test('the main window opens at its default size with a locked-down page', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  await ctx.flush();
  const win = mainOf(ctx);
  assert.equal(win.options.title, 'Axiboard');
  assert.deepEqual([win.options.width, win.options.height, win.options.minWidth, win.options.minHeight], [1400, 900, 800, 500]);
  const preferences = h.need(win.options.webPreferences);
  assert.deepEqual(preferences, {
    preload: preferences.preload,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    contextIsolation: true,
    webviewTag: true,
  });
  assert.match(String(preferences.preload), /preload/);
  assert.equal(win.setBoundsCalls, 0);
  assert.equal(h.need(ctx.menu.template).template.length, 3);
  assert.equal(ctx.app.about?.applicationName, 'Axiboard');
  assert.equal(typeof ctx.protocol.handled[h.need(ctx.protocol.schemes)[0].scheme], 'function');
});

test('a saved size and a position on a display are restored, a position off every display is not', async () => {
  const saved = { windowBounds: { x: 100, y: 120, width: 1000, height: 700 } };
  const ctx = await h.bootMain({ before: seedGlobal(saved) });
  const win = mainOf(ctx);
  assert.deepEqual([win.options.width, win.options.height], [1000, 700]);
  assert.deepEqual(win.getBounds(), { x: 100, y: 120, width: 1000, height: 700 });
  assert.equal(win.setBoundsCalls, 1);
  const off = await h.bootMain({ before: seedGlobal({ windowBounds: { x: 9000, y: 9000, width: 900, height: 600 } }) });
  assert.equal(mainOf(off).setBoundsCalls, 0);
  assert.deepEqual([mainOf(off).options.width, mainOf(off).options.height], [900, 600]);
  const sizeOnly = await h.bootMain({ before: seedGlobal({ windowBounds: { width: 900, height: 600 } }) });
  assert.equal(mainOf(sizeOnly).setBoundsCalls, 0);
  const noSize = await h.bootMain({ before: seedGlobal({ windowBounds: { x: 1, y: 2 } }) });
  assert.equal(mainOf(noSize).options.width, 1400);
});

test('a build with a name of its own keeps it as the window title', async () => {
  const ctx = await h.bootMain({
    before: (c) => {
      seedGlobal({})();
      c.app.name = 'Axiboard-Test';
    },
  });
  const win = mainOf(ctx);
  assert.equal(win.options.title, 'Axiboard-Test');
  let prevented = 0;
  win.emit('page-title-updated', {
    preventDefault() {
      prevented += 1;
    },
  });
  assert.equal(prevented, 1);
  const plain = await h.bootMain({ before: seedGlobal({}) });
  let kept = 0;
  mainOf(plain).emit('page-title-updated', {
    preventDefault() {
      kept += 1;
    },
  });
  assert.equal(kept, 0);
});

test('the page may open only the sidebar window, and links go to the browser', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  const webContents = h.having(mainOf(ctx).webContents, 'openHandler');
  assert.deepEqual(webContents.openHandler({ url: 'https://example.test/a', frameName: '' }), { action: 'deny' });
  assert.deepEqual(webContents.openHandler({ url: 'ftp://example.test/a', frameName: '' }), { action: 'deny' });
  assert.deepEqual(ctx.electron.shell.opened, ['https://example.test/a']);
  const sidebar = webContents.openHandler({ url: 'about:blank', frameName: 'axiboard-sidebar' });
  assert.equal(sidebar.action, 'allow');
  assert.match(String(h.need(sidebar.overrideBrowserWindowOptions).title), /Sidebar$/);
  const child = new ctx.electron.BrowserWindow({ width: 380, height: 820 });
  webContents.emit('did-create-window', child, { frameName: 'axiboard-sidebar' });
  webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  assert.equal(child.state.destroyed, false);
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(child.state.destroyed, false);
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(child.state.destroyed, true);
});

test('the page cannot navigate away, and window.open is routed through the app', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  const { webContents } = mainOf(ctx);
  const navigate = (/** @type {string} */ url) => {
    const event = preventable();
    webContents.emit('will-navigate', event, url);
    return event.prevented;
  };
  assert.equal(navigate(webContents.getURL()), false);
  assert.equal(navigate('https://example.test/x'), true);
  assert.equal(navigate('file:///elsewhere.html'), true);
  assert.deepEqual(ctx.electron.shell.opened, ['https://example.test/x']);
  webContents.emit('did-finish-load');
  assert.match(h.last(webContents.scripts), /window\.open = function/);
  assert.match(h.last(webContents.scripts), /window\.api\.openExternal/);
});

test('a reload shortcut is stopped, the other keys go through', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  const { webContents } = mainOf(ctx);
  const press = (/** @type {object} */ input) => {
    const event = preventable();
    webContents.emit('before-input-event', event, input);
    return event.prevented;
  };
  assert.equal(press(key({ key: 'R', meta: true })), true);
  assert.equal(press(key({ key: 'r', control: true, shift: true })), true);
  assert.equal(press(key({ key: 'r', control: true })), false);
  assert.equal(press(key({ key: 'x', meta: true })), false);
  assert.equal(press({ type: 'keyUp', key: 'r', meta: true }), false);
});

test('the window saves its bounds after a move, unless it is minimized, and at close', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  const win = mainOf(ctx);
  win.bounds = { x: 5, y: 6, width: 1111, height: 777 };
  win.emit('resize');
  win.emit('move');
  assert.equal(ctx.timers.filter((t) => t.ms === 500 && !t.cleared).length, 1);
  await ctx.fire(500);
  assert.deepEqual(db().getSetting('global')?.windowBounds, { x: 5, y: 6, width: 1111, height: 777 });
  win.bounds = { x: 1, y: 1, width: 1200, height: 800 };
  win.state.minimized = true;
  win.emit('move');
  await ctx.fire(500);
  assert.equal(db().getSetting('global')?.windowBounds?.width, 1111);
  win.state.destroyed = true;
  win.emit('move');
  await ctx.fire(500);
  win.state.destroyed = false;
  win.emit('close', { preventDefault() {} });
  assert.equal(db().getSetting('global')?.windowBounds?.width, 1111);
  win.state.minimized = false;
  win.emit('move');
  win.emit('close', { preventDefault() {} });
  assert.equal(ctx.timers.filter((t) => t.ms === 500 && !t.cleared).length, 0);
  assert.equal(db().getSetting('global')?.windowBounds?.width, 1200);
});

test('a place that cannot be saved is logged, and the window goes on', async () => {
  const real = h.real('db');
  const state = { fail: false };
  const ctx = await h.bootMain({
    stubs: {
      'db.setSetting': (/** @type {string} */ name, /** @type {unknown} */ value) => {
        if (state.fail) {
          throw new Error('database is closed');
        }
        return real.setSetting(name, value);
      },
    },
    before: seedGlobal({}),
  });
  const win = mainOf(ctx);
  state.fail = true;
  win.emit('move');
  await ctx.fire(500);
  assert.ok(ctx.logCalls.some(([level, text, err]) => level === 'error' && text === '[main window] remembering its place failed' && h.record(err).message === 'database is closed'));
  state.fail = false;
});

test('on macOS closing the window hides it while remote access runs', async () => {
  const ctx = await h.bootMain({ platform: 'darwin', before: seedGlobal({}) });
  const win = mainOf(ctx);
  const closeEvent = () => {
    const event = preventable();
    win.emit('close', event);
    return event.prevented;
  };
  assert.equal(closeEvent(), false);
  ctx.fakes.remote.running = true;
  assert.equal(closeEvent(), true);
  assert.equal(win.state.visible, false);
  assert.deepEqual(
    ctx.fakes.remote.events.filter(([channel]) => channel === 'window-visibility'),
    [['window-visibility', false]],
  );
  /** @type {unknown[]} */
  const seen = [];
  /** @type {typeof import('../../src/main/broadcast')} */
  const { addSink } = require(h.src('broadcast.ts'));
  addSink((channel, args) => {
    if (channel === 'window-visibility') seen.push(args[0]);
  });
  win.emit('restore');
  assert.equal(h.last(seen), true);
});

test('closing the main window ends the sessions it started and its other windows', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  await ctx.flush();
  const win = mainOf(ctx);
  const activeSessions = sessionsOf(ctx);
  /** @type {string[]} */
  const killed = [];
  const session = (/** @type {string} */ id, /** @type {import('./types').FakeSession} */ extra = {}) => ({ id, exited: false, pty: { kill: () => killed.push(id) }, ...extra });
  activeSessions.set('running', session('running'));
  activeSessions.set('kept', session('kept', { pty: { detach: true, kill: () => killed.push('kept') } }));
  activeSessions.set('gone', session('gone', { exited: true }));
  activeSessions.set(
    'broken',
    session('broken', {
      pty: {
        kill() {
          throw new Error('already dead');
        },
      },
    }),
  );
  const sidebar = new ctx.electron.BrowserWindow({ width: 380, height: 820 });
  win.webContents.emit('did-create-window', sidebar, { frameName: 'axiboard-sidebar' });
  win.emit('closed');
  assert.deepEqual(killed, ['running']);
  assert.deepEqual([...activeSessions.keys()], ['kept']);
  assert.equal(sidebar.state.destroyed, true);
  activeSessions.clear();
  assert.equal(ctx.first('createTaskManager').result.listProcesses().length, 0);
});

// ctx.calls also holds the calls of the modules main wires (objects): the ones of the web contents are lists.
const webContentsCalls = (/** @type {Ctx} */ ctx, /** @type {string} */ name) => ctx.calls.filter((call) => Array.isArray(call)).filter((call) => call[0] === `webContents.${name}`);
const throttling = (/** @type {Ctx} */ ctx) => webContentsCalls(ctx, 'setBackgroundThrottling').map(([, allowed]) => allowed);

test("the main window's page runs in the background while a session runs or the sidebar shows it, and is throttled otherwise", async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  await ctx.flush();
  const { emit } = h.real('broadcast');
  const activeSessions = sessionsOf(ctx);
  assert.deepEqual(throttling(ctx), [true], 'a window starts throttled');
  emit('terminal-data', 'nobody', 'x');
  assert.deepEqual(throttling(ctx), [true], 'output of no session holds nothing');
  const first = { exited: false, pty: {} };
  activeSessions.set('s1', first);
  emit('terminal-data', 's1', 'x');
  emit('terminal-data', 's1', 'y');
  assert.deepEqual(throttling(ctx), [true, false], 'told once');
  const second = { exited: false, pty: {} };
  activeSessions.set('s2', second);
  first.exited = true;
  emit('process-exited', 's1', 0);
  assert.deepEqual(throttling(ctx), [true, false], 'another one runs');
  const { throttle } = h.having(ctx.first('createSidebarWindow').args[0], 'throttle');
  throttle.hold('sidebar', true);
  second.exited = true;
  emit('process-exited', 's2', 0);
  assert.deepEqual(throttling(ctx), [true, false], 'the sidebar holds it');
  throttle.hold('sidebar', false);
  assert.deepEqual(throttling(ctx), [true, false, true]);
  activeSessions.clear();
  const win = mainOf(ctx);
  activeSessions.set('s3', { exited: false, pty: {} });
  emit('terminal-data', 's3', 'x');
  win.emit('closed');
  const before = throttling(ctx).length;
  ctx.app.emit('activate');
  assert.deepEqual(throttling(ctx).slice(before), [false], 'a window made while a session runs does not start throttled');
  activeSessions.clear();
});

test('a main window that cannot load its page says so in the log', async () => {
  const ctx = await h.bootMain({
    before: (c) => {
      seedGlobal({})();
      c.electron.BrowserWindow.prototype.loadFile = () => Promise.reject(new Error('ERR_FILE_NOT_FOUND'));
    },
  });
  await ctx.flush();
  assert.ok(ctx.logCalls.some(([level, text, err]) => level === 'warn' && text === '[window] the main window did not load' && h.record(err).message === 'ERR_FILE_NOT_FOUND'));
});

test('a crashed page of the main window loads again, a hung one is asked about, and nothing is done while the app quits', async () => {
  const ctx = await h.bootMain({ before: seedGlobal({}) });
  const win = mainOf(ctx);
  ctx.electron.BrowserWindow.fromContents = win;
  const reloads = () => webContentsCalls(ctx, 'reload').length;
  ctx.app.emit('render-process-gone', {}, win.webContents, { reason: 'crashed', exitCode: 139 });
  assert.equal(reloads(), 1);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[page] window 1 (index.html) is gone: crashed, exit code 139'));
  ctx.app.emit('web-contents-created', {}, win.webContents);
  win.webContents.emit('unresponsive');
  await ctx.flush();
  assert.equal(h.record(h.last(ctx.dialog.calls)[2]).message, 'This window is not responding');
  ctx.app.emit('before-quit', { preventDefault() {} });
  ctx.app.emit('render-process-gone', {}, win.webContents, { reason: 'killed', exitCode: 0 });
  assert.equal(reloads(), 1);
  ctx.electron.BrowserWindow.fromContents = null;
});
