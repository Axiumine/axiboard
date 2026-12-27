// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-windows.ts: the size a session window opens at, its launches, and a page that is gone or does not load.
const srcPaths = require('../testing/paths');
const { setup } = require('./helpers/session-windows-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { RETURNING } = require(srcPaths.file('session-windows'));

test("a session window opens at the main window's size, 24 px down and right, once per session", async () => {
  const { windows, session, created, forward } = setup();
  const s1 = session('s1', { projectPath: '/Users/demo/app', runtime: 'claude' });
  session('t1', { projectPath: '/Users/demo/app', isPlainTerminal: true });
  await windows.open('s1');
  assert.equal(created.length, 1);
  const [{ kind, options, win }] = created;
  assert.equal(kind, 'session');
  assert.deepEqual(options.bounds, { x: 124, y: 74, width: 1200, height: 800 });
  assert.equal(path.basename(win.loaded.file), 'index.html');
  assert.deepEqual(win.loaded.options.query, { sessionWindow: 's1', projectPath: '/Users/demo/app', kind: 'cli', runtime: 'claude' });

  // Again, before and after its page took the session: the same window comes forward.
  await windows.open('s1');
  windows.reattach('s1', s1, win.webContents);
  await windows.open('s1');
  assert.equal(created.length, 1);
  assert.deepEqual(forward, [win, win]);
  assert.equal(windows.focus('s1'), true);
  assert.equal(windows.focus('nope'), false);

  await windows.open('t1');
  assert.deepEqual(created[1].options.bounds, { x: 148, y: 98, width: 1200, height: 800 }, 'a second one does not hide the first');
  assert.deepEqual(created[1].win.loaded.options.query, { sessionWindow: 't1', projectPath: '/Users/demo/app', kind: 'terminal' });
  assert.equal(windows.close('t1'), true);
  assert.equal(created[1].win.closed, true);
  assert.equal(windows.close('t1'), false);
  await windows.open('');
  await windows.open(42);
  assert.equal(created.length, 2);

  // They close with the main window.
  windows.closeAll();
  assert.equal(win.closed, true);
  assert.equal(windows.ownerOf(s1), RETURNING);
});

test('a session window relays its launches, the main window moves the new session to it, and what it shows counts as seen', async () => {
  const { windows, main, session, popOut, take, sessionNotices } = setup();
  const s1 = session('s1');
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);
  take(win.webContents);

  // A split in the window: the main window starts the session, then hands it over.
  assert.equal(windows.run(win.webContents, 'launchNewSession', [{ id: 'p1' }, { focus: false }]), true);
  assert.deepEqual(take(main), [['session-window-run', 'launchNewSession', [{ id: 'p1' }, { focus: false }], win.webContents.id]]);
  assert.equal(windows.run(win.webContents, 'openRawTerminalSession', ['/Users/demo/app']), true);
  assert.equal(take(main).length, 1);
  assert.equal(windows.run(win.webContents, 'deleteEverything', []), false);
  assert.equal(windows.run(win.webContents, 'launchNewSession', 'not a list'), false);
  assert.equal(windows.run(main, 'launchNewSession', []), false, 'only a session window relays');
  assert.equal(windows.run(null, 'launchNewSession', []), false);
  assert.deepEqual(take(main), []);

  const s2 = session('s2');
  for (const token of [undefined, 'launch-1']) assert.equal(windows.move(main, 's2', win.webContents.id, token), true);
  assert.deepEqual(take(win.webContents), [
    ['move-session-to-window', 's2'],
    ['move-session-to-window', 's2', 'launch-1'],
  ]); // a launch's token goes along
  assert.equal(windows.move(win.webContents, 's2', win.webContents.id), false, 'only the main window moves sessions');
  assert.equal(windows.move(main, 's2', 999), false);
  assert.equal(windows.move(main, '', win.webContents.id), false);
  // The window adopts it by reattaching it.
  windows.reattach('s2', s2, win.webContents);
  assert.equal(windows.ownerOf(s2), win.webContents);

  // The session on the window's screen is seen; the main window hears it as remote-viewing.
  take(main);
  windows.viewing(win.webContents, 's2');
  assert.deepEqual(sessionNotices.viewingIds(), ['s2']);
  assert.deepEqual(take(main), [['remote-viewing', ['s2']]]);
  windows.viewing(main, 's1');
  windows.viewing(null, 's1');
  assert.deepEqual(sessionNotices.viewingIds(), ['s2'], 'only a session window says what it shows');
  windows.viewing(win.webContents, null);
  assert.deepEqual(sessionNotices.viewingIds(), []);

  // The main window takes one back: the window keeps the other, and stays open.
  windows.reattach('s1', s1, main);
  assert.equal(win.closed, false);
  assert.equal(windows.ownerOf(s2), win.webContents);
  // A window that is not a session window is not one.
  assert.equal(windows.isSessionWindow(win.webContents), true);
  assert.equal(windows.isSessionWindow(main), false);
  assert.equal(windows.ownerWindow('s2'), win);
  assert.equal(windows.ownerWindow('s1'), null);
});

test("a session a session window starts is that window's; one the main window or a phone starts changes nothing", async () => {
  const { windows, main, session, popOut, take } = setup();
  const s1 = session('s1');
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);
  take(win.webContents);

  // open-terminal's spawn path: a fresh session object, then takeOwnership.
  const fromMain = session('new-main');
  assert.equal(windows.takeOwnership(fromMain, main), false);
  const fromPhone = session('new-phone');
  assert.equal(windows.takeOwnership(fromPhone, null), false);
  assert.equal(windows.ownerOf(fromMain), null);
  assert.equal(windows.ownerOf(fromPhone), null);
  assert.deepEqual(take(main), [], 'nothing is emitted');
  assert.deepEqual(take(win.webContents), []);

  const fromWindow = session('new-window');
  assert.equal(windows.takeOwnership(fromWindow, win.webContents), true);
  assert.equal(windows.ownerOf(fromWindow), win.webContents);
  assert.deepEqual(take(main), [['session-owner-changed', 'new-window', 'window', false]]);
  assert.deepEqual(take(win.webContents), [['session-owner-changed', 'new-window', 'window', true]]);
});

test('a window whose page is gone holds its sessions at once, before its closed event', async () => {
  const { windows, main, session, output, popOut, take, data } = setup();
  const s1 = session('s1');
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);

  // Electron destroys the webContents; the window's closed event has not come yet.
  win.webContents.destroy();
  assert.equal(win.closed, false);
  assert.equal(windows.ownerOf(s1), RETURNING);
  assert.deepEqual(take(main), [['session-owner-changed', 's1', 'returning', false]]);
  output('s1', s1, 'meanwhile');
  assert.deepEqual(data(main), [], 'no output streams to the main window');
  assert.equal(windows.mayControl(s1, main), false);

  // The closed event that follows changes nothing more.
  win.close();
  assert.deepEqual(take(main), []);
  assert.equal(windows.ownerOf(s1), RETURNING);
});

test('a window whose page does not load is closed and logged, and the next open makes a new one', async () => {
  const { windows, session, created, forward, logged, loadWith } = setup();
  session('s1');
  loadWith(() => Promise.reject(new Error('ERR_FILE_NOT_FOUND')));
  await windows.open('s1');
  assert.equal(created.length, 1);
  assert.equal(created[0].win.closed, true);
  assert.equal(logged.length, 1);
  assert.match(logged[0], /could not load the window of s1: ERR_FILE_NOT_FOUND/);
  assert.equal(windows.windowFor('s1'), null);
  assert.equal(windows.focus('s1'), false);

  // Closed while its page loaded: nothing to log, nothing left behind.
  loadWith((w) => {
    w.close();
    return Promise.reject(new Error('ERR_ABORTED'));
  });
  await windows.open('s1');
  assert.equal(created.length, 2);
  assert.equal(logged.length, 1);
  assert.equal(windows.windowFor('s1'), null);

  loadWith(() => Promise.resolve());
  await windows.open('s1');
  assert.equal(created.length, 3);
  assert.equal(created[2].win.closed, false);
  assert.equal(windows.windowFor('s1'), created[2].win);
  assert.deepEqual(forward, []);
});
