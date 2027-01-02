// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { setup } = require('./helpers/session-windows-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { RETURNING, ROUTED_CHANNELS, SESSION_WINDOW_EVENTS } = require(srcPaths.file('session-windows'));

test('output of a popped-out session goes only to its window', async () => {
  const { windows, main, session, output, popOut, emit, take, data } = setup();
  const s1 = session('s1');
  const s2 = session('s2');
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);
  take(win.webContents);

  output('s1', s1, 'one');
  output('s2', s2, 'two');
  assert.deepEqual(data(main), [['terminal-data', 's2', 'two']]);
  assert.deepEqual(data(win.webContents), [['terminal-data', 's1', 'one']]);
  assert.equal(windows.routesAway('terminal-data', ['s1', 'one']), true);
  assert.equal(windows.routesAway('terminal-data', ['s2', 'two']), false);

  // The IDE events of a session follow its output: only to its window.
  take(main);
  take(win.webContents);
  emit('mcp-open-diff', 's1', 'd1', { file: 'a.js' });
  emit('mcp-open-file', 's1', { file: 'a.js' });
  emit('mcp-close-tab', 's1', 'd1');
  emit('mcp-close-all-diffs', 's1');
  emit('mcp-diff-resolved', 's1', 'd1', 'accept');
  emit('mcp-close-all-diffs', 's2');
  assert.deepEqual(ROUTED_CHANNELS, ['terminal-data', 'mcp-open-diff', 'mcp-open-file', 'mcp-close-tab', 'mcp-close-all-diffs', 'mcp-diff-resolved']);
  assert.deepEqual(take(main), [['mcp-close-all-diffs', 's2']]);
  assert.deepEqual(
    take(win.webContents).map(([channel]) => channel),
    ROUTED_CHANNELS.slice(1),
  );

  // Other events still reach the main window, and the session window too when it lives on them.
  emit('cli-busy-state', 's1', true);
  assert.deepEqual(take(main), [['cli-busy-state', 's1', true]]);
  assert.deepEqual(take(win.webContents), [['cli-busy-state', 's1', true]]);
});

test('a reattach from the window takes ownership and replays to it once', async () => {
  const { windows, main, session, popOut, take, data } = setup();
  const s1 = session('s1', { altScreen: true, outputBuffer: ['a', 'b'] });
  const win = await popOut('s1');
  take(main);

  assert.equal(windows.ownerOf(s1), null);
  windows.reattach('s1', s1, win.webContents);
  assert.equal(windows.ownerOf(s1), win.webContents);
  assert.equal(windows.windowFor('s1'), win);
  assert.deepEqual(data(win.webContents), [
    ['terminal-data', 's1', '\x1b[?1049h'],
    ['terminal-data', 's1', 'a'],
    ['terminal-data', 's1', 'b'],
    ['terminal-data', 's1', '\x1b[?25l'],
  ]);
  // The end of the replay, after it on the same path: the window answers the terminal again from there.
  assert.deepEqual(win.webContents.sent.at(-1), ['terminal-replayed', 's1']);
  assert.deepEqual(data(main), [], 'the main window gets no replay');
  // Each window hears whether the session is its own now.
  assert.deepEqual(take(main), [['session-owner-changed', 's1', 'window', false]]);
  assert.deepEqual(
    take(win.webContents).filter(([channel]) => channel === 'session-owner-changed'),
    [['session-owner-changed', 's1', 'window', true]],
  );
  // Taking it again changes nothing.
  assert.equal(windows.takeOwnership(s1, win.webContents), false);
  assert.deepEqual(take(main), []);

  // A remote reattach (the phone, a schedule: no window) replays to the
  // window that owns it, and the owner stays.
  assert.equal(windows.reattach('s1', s1, null), win.webContents);
  assert.equal(windows.ownerOf(s1), win.webContents);
  assert.deepEqual(
    take(win.webContents),
    [
      ['terminal-data', 's1', '\x1b[?1049h'],
      ['terminal-data', 's1', 'a'],
      ['terminal-data', 's1', 'b'],
      ['terminal-data', 's1', '\x1b[?25l'],
      ['terminal-replayed', 's1'],
    ],
    'one replay, and no session-owner-changed',
  );
  assert.deepEqual(take(main), []);

  // The main window takes it back: the replay is its own, and the window,
  // left with no session, closes.
  windows.reattach('s1', s1, main);
  assert.equal(windows.ownerOf(s1), null);
  assert.deepEqual(take(main), [
    ['session-owner-changed', 's1', 'main', true],
    ['terminal-data', 's1', '\x1b[?1049h'],
    ['terminal-data', 's1', 'a'],
    ['terminal-data', 's1', 'b'],
    ['terminal-data', 's1', '\x1b[?25l'],
    ['terminal-replayed', 's1'],
  ]);
  assert.deepEqual(take(win.webContents), [['session-owner-changed', 's1', 'main', false]]);
  assert.equal(win.closed, true);
});

test('a CLI the user added is replayed in its window on the screen it draws, with its cursor; a shell without that screen', async () => {
  const { windows, take, session, popOut } = setup();
  const otherCli = { id: 'mine', name: 'Mine' };
  for (const [id, extra, first] of [
    ['mine', { otherCli }, [['terminal-data', 'mine', '\x1b[?1049h']]],
    ['shell', {}, []],
  ]) {
    const s = session(id, { isPlainTerminal: true, altScreen: true, outputBuffer: ['a'], ...extra });
    const win = await popOut(id);
    windows.reattach(id, s, win.webContents);
    const replay = take(win.webContents).filter(([channel]) => channel !== 'session-owner-changed');
    assert.deepEqual(replay, [...first, ['terminal-data', id, 'a'], ['terminal-replayed', id]]);
  }
});

test('resize and close from a window that is not the owner are ignored and a remote call is allowed', async () => {
  const { windows, main, session, popOut } = setup();
  const s1 = session('s1', { isPlainTerminal: true });
  const s2 = session('s2', { isPlainTerminal: true });
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  const other = await popOut('s2');
  windows.reattach('s2', s2, other.webContents);
  const s3 = session('s3', { isPlainTerminal: true });

  assert.equal(windows.mayControl(s1, win.webContents), true);
  assert.equal(windows.mayControl(s1, main), false);
  assert.equal(windows.mayControl(s1, other.webContents), false);
  assert.equal(windows.mayControl(s1, null), true, 'a remote call has no window');
  assert.equal(windows.mayControl(s3, main), true);
  assert.equal(windows.mayControl(s3, win.webContents), false);

  // main.js's terminal-resize and close-terminal handlers (app/terminal-size.ts), run against these windows.
  const { register } = require(srcPaths.file('src/main/app/terminal-size.ts'));
  const handlers = {};
  const resized = [];
  const fanned = [];
  for (const s of [s1, s3]) s.pty = { resize: (cols, rows) => resized.push([s === s1 ? 's1' : 's3', cols, rows]) };
  const context = {
    ipcMain: {
      on: (channel, fn) => {
        handlers[channel] = fn;
      },
    },
    activeSessions: new Map([
      ['s1', s1],
      ['s3', s3],
    ]),
    sessionWindows: windows,
    terminalFanout: { resized: (s, cols, rows) => fanned.push([cols, rows]) },
    setTimeout: () => 0,
  };
  register(context.ipcMain, () => context);
  handlers['terminal-resize']({ sender: main }, 's1', 80, 24);
  handlers['terminal-resize']({ sender: other.webContents }, 's1', 81, 24);
  assert.deepEqual(resized, [], 'only the owner sizes the PTY');
  assert.equal(s1.desktopSize, undefined);
  handlers['terminal-resize']({ sender: win.webContents }, 's1', 120, 40);
  handlers['terminal-resize'](null, 's1', 100, 30);
  handlers['terminal-resize']({ sender: main }, 's3', 90, 20);
  assert.deepEqual(resized, [
    ['s1', 120, 40],
    ['s1', 100, 30],
    ['s3', 90, 20],
  ]);
  assert.deepEqual(fanned, [
    [120, 40],
    [100, 30],
    [90, 20],
  ]);

  s1.rendererAttached = true;
  handlers['close-terminal']({ sender: main }, 's1');
  assert.equal(s1.rendererAttached, true, 'the main window does not detach a session it does not show');
  handlers['close-terminal'](null, 's1');
  assert.equal(s1.rendererAttached, false);
});

test('closing the window holds output until the main window reattaches', async () => {
  const { windows, main, session, output, popOut, take, data, sessionNotices } = setup();
  const s1 = session('s1', { outputBuffer: ['before'] });
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  windows.viewing(win.webContents, 's1');
  assert.deepEqual(sessionNotices.viewingIds(), ['s1']);
  take(main);

  win.close();
  assert.equal(windows.ownerOf(s1), RETURNING);
  assert.deepEqual(take(main), [
    ['session-owner-changed', 's1', 'returning', false],
    ['remote-viewing', []],
  ]);
  assert.deepEqual(sessionNotices.viewingIds(), [], 'what the window had on screen is no longer seen');

  // Nothing is sent while it is on its way back, not even to a remote reattach.
  const sentToWindow = win.webContents.sent.length;
  output('s1', s1, 'during');
  windows.reattach('s1', s1, null);
  assert.deepEqual(take(main), []);
  assert.equal(win.webContents.sent.length, sentToWindow);
  assert.equal(windows.ownerOf(s1), RETURNING);
  assert.equal(windows.mayControl(s1, main), false, 'not before the main window has it again');

  // The main window reattaches: one replay, with what came meanwhile.
  windows.reattach('s1', s1, main);
  assert.equal(windows.ownerOf(s1), null);
  assert.deepEqual(take(main), [
    ['session-owner-changed', 's1', 'main', true],
    ['terminal-data', 's1', 'before'],
    ['terminal-data', 's1', 'during'],
    ['terminal-data', 's1', '\x1b[?25l'],
    ['terminal-replayed', 's1'],
  ]);
  output('s1', s1, 'after');
  assert.deepEqual(data(main), [['terminal-data', 's1', 'after']]);
  assert.equal(windows.mayControl(s1, main), true);
});

test('a destroyed owner counts as the main window', async () => {
  const { windows, main, session, output, popOut, take, data } = setup();
  const s1 = session('s1', { outputBuffer: ['x'] });
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);

  // Gone before any of its events came (they would make it RETURNING: the next test).
  win.webContents.destroyed = true;
  assert.equal(windows.ownerOf(s1), null);
  assert.equal(windows.windowFor('s1'), null);
  assert.equal(windows.routesAway('terminal-data', ['s1', 'y']), false);
  output('s1', s1, 'y');
  assert.deepEqual(data(main), [['terminal-data', 's1', 'y']]);
  assert.equal(windows.mayControl(s1, main), true);
  take(main);
  // A remote reattach replays to the main window, as it always did.
  windows.reattach('s1', s1, null);
  assert.deepEqual(data(main), [
    ['terminal-data', 's1', 'x'],
    ['terminal-data', 's1', 'y'],
    ['terminal-data', 's1', '\x1b[?25l'],
  ]);
});

test('ownership follows a re-key', async () => {
  const { windows, main, activeSessions, session, popOut, emit, take, data } = setup();
  const s = session('tmp-1');
  const win = await popOut('tmp-1');
  windows.reattach('tmp-1', s, win.webContents);
  take(main);
  take(win.webContents);

  // Codex's transcript appears: the same session object, under its real id.
  activeSessions.delete('tmp-1');
  s.realSessionId = 'real-1';
  activeSessions.set('real-1', s);
  emit('terminal-data', 'real-1', 'out');
  assert.deepEqual(data(main), []);
  assert.deepEqual(data(win.webContents), [['terminal-data', 'real-1', 'out']]);
  assert.equal(windows.windowFor('real-1'), win);

  // Closed, it is on its way back under the id it has now.
  take(main);
  win.close();
  assert.deepEqual(
    take(main).filter(([channel]) => channel === 'session-owner-changed'),
    [['session-owner-changed', 'real-1', 'returning', false]],
  );
});

test('schedule-due and remote events never reach a session window', async () => {
  const { windows, main, session, popOut, emit, take } = setup();
  const s1 = session('s1');
  const win = await popOut('s1');
  windows.reattach('s1', s1, win.webContents);
  take(main);
  take(win.webContents);

  const kept = ['schedule-due', 'updater-event', 'remote-viewing', 'remote-mark-read', 'remote-access-status', 'session-notices-changed', 'window-visibility', 'project-plan-changed'];
  for (const channel of kept) emit(channel, 'x');
  assert.deepEqual(take(win.webContents), []);
  assert.deepEqual(
    take(main).map(([channel]) => channel),
    kept,
  );

  // What a session window lives on reaches it.
  for (const channel of SESSION_WINDOW_EVENTS) emit(channel, 's1', true);
  assert.deepEqual(
    take(win.webContents).map(([channel]) => channel),
    SESSION_WINDOW_EVENTS,
  );
  assert.deepEqual(SESSION_WINDOW_EVENTS, [
    'projects-changed',
    'harnesses-changed',
    'global-settings-changed',
    'session-detected',
    'session-forked',
    'process-exited',
    'cli-busy-state',
    'cli-subagent-state',
    'terminal-notification',
    'command-catalog-updated',
    'installers-changed',
    'file-changed',
    'session-owner-changed',
    'session-context',
    'session-quiet',
    'session-awaiting',
    'handoffs-changed',
    'session-changes-changed',
    'session-pull-requests-changed',
    'sessions-later-changed',
    'prompt-improver-settings-changed',
    'confirmations-changed',
    'agent-profiles-changed',
  ]);
});
