// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of ipc-remote-settings-windows.coverage.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { settingsRig, windowsRig, fakeWin } = require('./helpers/ipc-remote-settings-windows-coverage-world');

test('get-harnesses lists the CLIs that can launch, with their switch', () => {
  const { rec } = settingsRig({ disabledHarnessIds: () => new Set(['codex']) });
  assert.deepEqual(rec.invoke('get-harnesses'), [
    { id: 'claude', label: 'Claude', enabled: true },
    { id: 'codex', label: 'Codex', enabled: false },
  ]);
});

test('get-codex-models reads the catalog of Codex, or an empty list without one', () => {
  assert.deepEqual(settingsRig().rec.invoke('get-codex-models'), [{ id: 'm' }]);
  assert.deepEqual(settingsRig({ getHarness: () => ({}) }).rec.invoke('get-codex-models'), []);
  assert.deepEqual(settingsRig({ getHarness: () => null }).rec.invoke('get-codex-models'), []);
  assert.deepEqual(settingsRig({ getHarness: () => ({ readModelCatalog: () => null }) }).rec.invoke('get-codex-models'), []);
});

test('get-shell-profiles makes the profiles again, in the background, and answers them', async () => {
  const { rec } = settingsRig();
  assert.deepEqual(await rec.invoke('get-shell-profiles'), [{ id: 'sh', name: 'Shell', extra: 1, again: true, saved: 'dark' }]);
});

test('get-effective-settings asks for the settings of a project', () => {
  assert.deepEqual(settingsRig().rec.invoke('get-effective-settings', '/p'), { effectiveFor: '/p' });
});

test('zoom-page zooms the page that asks, half a level at a time, back to the start with 0, and nothing for anything else', () => {
  const { rec } = windowsRig();
  let level = 0;
  const page = {
    getZoomLevel: () => level,
    setZoomLevel: (next) => {
      level = next;
    },
  };
  for (const step of [1, 1, -1, 'big', 2]) rec.sendWith('zoom-page', { sender: page }, step);
  assert.equal(level, 0.5);
  rec.sendWith('zoom-page', { sender: page }, 0);
  assert.equal(level, 0);
  rec.sendWith('zoom-page', null, 1);
  assert.equal(level, 0);
});

test('open-tool-window and open-project-window hand the request to main.ts', () => {
  const { rec, log } = windowsRig();
  assert.equal(rec.invoke('open-tool-window', 5), true);
  assert.deepEqual(log, [['tool', '5']]);
  assert.deepEqual(rec.invoke('open-project-window', 'p1', 'git'), ['open', 'p1', 'git']);
});

test('a project window that is asked for with what to show gets it once its page is there', () => {
  const asks = (answer, show) => {
    const { rec, projectWindows } = windowsRig({ openProjectWindow: () => answer });
    const page = Object.assign(new EventEmitter(), { sent: [], send: (...args) => page.sent.push(args) });
    projectWindows.set('p1\nsessions', { webContents: page, isDestroyed: () => false });
    assert.equal(rec.invoke('open-project-window', 'p1', 'sessions', show), answer);
    rec.sendWith('tab-window-ready', { sender: page });
    return page.sent;
  };
  assert.deepEqual(asks(true, { sessionId: 's1', op: 'mine' }), [['tab-window-action', { sessionId: 's1', op: 'show-here' }, []]]);
  for (const [answer, show] of [
    [true, undefined],
    [true, 's1'],
    [false, { sessionId: 's1' }],
  ])
    assert.deepEqual(asks(answer, show), []);
});

test("switch-project-window-tab refuses the map's window", () => {
  const { rec, projectWindows } = windowsRig();
  const map = fakeWin('map');
  projectWindows.set('*\nmap', map);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: map.webContents }, 'git'), { switched: false });
});

test('focus-project-window brings a live window of that tab forward, and says false otherwise', () => {
  const { rec, log, projectWindows } = windowsRig();
  const live = fakeWin('live');
  projectWindows.set('p1\nfiles', live);
  projectWindows.set('p1\ngit', fakeWin('dead', { destroyed: true }));
  assert.equal(rec.invoke('focus-project-window', 'p1', 'files'), true);
  assert.deepEqual(log, [['forward', 'live']]);
  assert.equal(rec.invoke('focus-project-window', 'p1', 'git'), false);
  assert.equal(rec.invoke('focus-project-window', 'p2', 'files'), false);
  assert.equal(rec.invoke('focus-project-window', 7, 'files'), false);
  assert.equal(rec.invoke('focus-project-window', 'p1', 'unknown'), false);
  assert.equal(log.length, 1);
});

test('switch-project-window-tab moves the window of the asking contents to another tab', () => {
  const { rec, log, projectWindows } = windowsRig();
  const mine = fakeWin('mine');
  projectWindows.set('p1\nfiles', mine);
  const event = { sender: mine.webContents };
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'git'), { switched: true });
  assert.deepEqual([...projectWindows.keys()], ['p1\ngit']);
  assert.equal(projectWindows.get('p1\ngit'), mine);
  assert.deepEqual(log, ['remember']);
  // Already on that tab: nothing moves.
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'git'), { switched: true });
  assert.deepEqual(log, ['remember']);
});

test('switch-project-window-tab refuses the Note, an unknown tab, a stranger and a Note window', () => {
  const { rec, projectWindows, log } = windowsRig();
  const mine = fakeWin('mine');
  projectWindows.set('p1\nfiles', mine);
  const event = { sender: mine.webContents };
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'note'), { switched: false });
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', event, 'unknown'), { switched: false });
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: { id: 'stranger' } }, 'git'), { switched: false });
  const inNote = fakeWin('inNote');
  projectWindows.set('p2\nnote', inNote);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: inNote.webContents }, 'git'), { switched: false });
  assert.deepEqual([log, [...projectWindows.keys()]], [[], ['p1\nfiles', 'p2\nnote']]);
});

test('switch-project-window-tab brings the window the tab already has forward, and stays where it is', () => {
  const { rec, projectWindows, log } = windowsRig();
  const mine = fakeWin('mine');
  const other = fakeWin('other');
  projectWindows.set('p1\nfiles', mine);
  projectWindows.set('p1\ngit', other);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: mine.webContents }, 'git'), { switched: false });
  assert.deepEqual(log, [['forward', 'other']]);
  assert.equal(projectWindows.get('p1\nfiles'), mine);
  // A destroyed window of the target tab does not count: this one takes its key.
  projectWindows.set('p1\ngit', fakeWin('gone', { destroyed: true }));
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: mine.webContents }, 'git'), { switched: true });
  assert.equal(projectWindows.get('p1\ngit'), mine);
});

test('switch-project-window-tab ignores a destroyed window of the sender', () => {
  const { rec, projectWindows } = windowsRig();
  const dead = fakeWin('dead', { destroyed: true });
  projectWindows.set('p1\nfiles', dead);
  assert.deepEqual(rec.invokeWith('switch-project-window-tab', { sender: dead.webContents }, 'git'), { switched: false });
});

test('project-window-run lets a project window have the main window run something', () => {
  const main = fakeWin('main');
  const { rec, projectWindows, log } = windowsRig({ mainWindow: main });
  const child = fakeWin('child');
  projectWindows.set('p1\nfiles', child);
  const event = { sender: child.webContents };
  assert.equal(rec.invokeWith('project-window-run', event, 'open-session', ['s1']), true);
  assert.deepEqual(log, [['forward', 'main']]);
  // The main window is told which window asked, to answer it when the start fails.
  assert.deepEqual(fakeWin.sent.splice(0), [['main', 'project-window-run', 'open-session', ['s1'], 'child']]);
  assert.equal(rec.invokeWith('project-window-run', { sender: { id: 'stranger' } }, 'open-session', []), false);
  assert.equal(rec.invokeWith('project-window-run', event, 'unlisted', []), false);
  assert.equal(rec.invokeWith('project-window-run', event, 'open-session', 'not-a-list'), false);
  assert.equal(log.length, 1);
});

test('project-window-run leaves the user where they are when a session is restarted without being shown', () => {
  const { rec, projectWindows, log } = windowsRig({ mainWindow: fakeWin('main'), PROJECT_WINDOW_RUN: new Set(['restartSession']) });
  const child = fakeWin('child');
  projectWindows.set('p1\nfiles', child);
  const restart = (options) => rec.invokeWith('project-window-run', { sender: child.webContents }, 'restartSession', ['s1', options]);
  assert.equal(restart({ isShown: false }), true);
  assert.deepEqual(log, []);
  assert.equal(restart({ isShown: true }), true);
  assert.deepEqual(log, [['forward', 'main']]);
  assert.equal(fakeWin.sent.splice(0).length, 2);
});

test('relayed-start-failed tells the project window or the session window that asked, and only when the main window says it', () => {
  const [MAIN, PROJECT, SESSION, STRANGER, GONE, MISSING] = [1, 2, 3, 4, 5, 6];
  const main = fakeWin(MAIN);
  const { rec, projectWindows } = windowsRig({ mainWindow: main });
  const project = fakeWin(PROJECT);
  projectWindows.set('p1\nfiles', project);
  for (const win of [main, project, fakeWin(SESSION), fakeWin(STRANGER), fakeWin(GONE, { destroyed: true })]) windowsRig.contents.set(win.id, win.webContents);
  const fromMain = { sender: main.webContents };
  fakeWin.sent.length = 0;
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, PROJECT, 't1', 'no shell'), true);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, SESSION, null, 'claude not found'), true);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, PROJECT, '', 42), true);
  assert.deepEqual(fakeWin.sent.splice(0), [
    [PROJECT, 'relayed-start-failed', 't1', 'no shell'],
    [SESSION, 'relayed-start-failed', null, 'claude not found'],
    [PROJECT, 'relayed-start-failed', null, ''],
  ]);
  // Not the main window asking, a window that is neither of the two kinds, or one that is gone, unknown or not an id.
  assert.equal(rec.invokeWith('relayed-start-failed', { sender: project.webContents }, PROJECT, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, STRANGER, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, GONE, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, MISSING, 't1', 'x'), false);
  assert.equal(rec.invokeWith('relayed-start-failed', fromMain, String(PROJECT), 't1', 'x'), false);
  assert.deepEqual(fakeWin.sent, []);
});

test('relayed-start-failed is for the live main window alone', () => {
  for (const mainWindow of [null, fakeWin(1, { destroyed: true })]) {
    const { rec } = windowsRig({ mainWindow });
    assert.equal(rec.invokeWith('relayed-start-failed', { sender: { id: 1 } }, 2, 't1', 'x'), false);
  }
});

test('project-window-run does nothing without a live main window', () => {
  for (const mainWindow of [null, fakeWin('main', { destroyed: true })]) {
    const { rec, projectWindows, log } = windowsRig({ mainWindow });
    const child = fakeWin('child');
    projectWindows.set('p1\nfiles', child);
    assert.equal(rec.invokeWith('project-window-run', { sender: child.webContents }, 'open-session', []), false);
    assert.deepEqual(log, []);
  }
  const { rec, projectWindows } = windowsRig({ mainWindow: fakeWin('main') });
  projectWindows.set('p1\nfiles', fakeWin('child', { destroyed: true }));
  assert.equal(rec.invokeWith('project-window-run', { sender: { id: 'child' } }, 'open-session', []), false);
});

test('get-window-on-top reads the window of the asking contents', () => {
  const { rec } = windowsRig();
  assert.equal(rec.invokeWith('get-window-on-top', { sender: { id: 'known' } }), true);
  assert.equal(rec.invokeWith('get-window-on-top', { sender: { id: 'unknown' } }), false);
});

test('the pin and the session window channels are the ones of the pin and of session-windows', () => {
  const { rec, log } = windowsRig();
  assert.deepEqual(rec.invoke('set-window-on-top', true), ['pin', true]);
  assert.equal(rec.invoke('open-session-window', 's1'), 'open');
  assert.equal(rec.invoke('focus-session-window', 's1'), 'focus');
  assert.equal(rec.invoke('close-session-window', 's1'), 'close');
  assert.equal(rec.invokeWith('session-window-run', { sender: 'W' }, 'run-it', [1]), 'run');
  assert.equal(rec.invokeWith('session-window-run', null, 'run-it', [1]), 'run');
  assert.equal(rec.invokeWith('move-session-to-window', { sender: 'W' }, 's1', 3, 'relay'), 'move');
  assert.equal(rec.invokeWith('move-session-to-window', undefined, 's1', 3), 'move');
  rec.sendWith('session-window-viewing', { sender: 'W' }, 's1');
  rec.sendWith('session-window-viewing', null, 's1');
  assert.deepEqual(log, [
    ['open', 's1'],
    ['focus', 's1'],
    ['close', 's1'],
    ['run', 'W', 'run-it', [1]],
    ['run', undefined, 'run-it', [1]],
    ['move', 'W', 's1', 3, 'relay'],
    ['move', undefined, 's1', 3, undefined],
    ['viewing', 'W', 's1'],
    ['viewing', undefined, 's1'],
  ]);
});
