// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the app the main process may run for the user: which ones,
// in which window, and what is known of how it went.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { COMMANDS } = require(paths.file('src/common/shortcuts/commands'));
const { PROJECT_TABS, SETTINGS_PAGES, whyRefused } = require(paths.file('src/common/shortcuts/app-commands'));
const { PROJECT_WINDOW_TABS } = require(paths.file('src/main/app/project-windows'));
const { AppCommands } = require(paths.file('src/main/app/app-commands'));

const command = (id) => ({ kind: 'command', id });
const NO_SUCH = 'There is no such command or place.';

/** A window whose page answers `isDone`, or never when it is null; `during` runs while it does what it is asked. */
function windowOf(world, name, { isDone = true, during = () => {} } = {}) {
  const win = { name, isGone: false, asked: [], isDestroyed: () => win.isGone };
  win.webContents = {
    send(channel, id, asked) {
      const { until, ...command } = asked;
      win.asked.push([channel, command]);
      Object.assign(win, { lastId: id, until });
      during();
      if (isDone !== null) queueMicrotask(() => world.answer({ sender: win.webContents }, id, isDone));
    },
  };
  return win;
}

/** The app with a main window and what a test puts in front. */
function appOf({ main = {}, answerMs } = {}) {
  const world = { focused: null, places: new Set(), raised: [] };
  world.main = windowOf(world, 'main', main);
  const deps = {
    ipcMain: {
      on: (channel, listener) => {
        assert.equal(channel, 'answer-app-command');
        world.answer = listener;
      },
    },
    mainWindow: () => world.main,
    focusedWindow: () => world.focused,
    isPlace: (page) => world.places.has(page),
    bringForward: (win) => {
      world.raised.push(win.name);
    },
  };
  const commands = new AppCommands(deps, answerMs);
  return Object.assign(world, { commands, run: (asked) => commands.run(asked) });
}

/** The window of a project or of a session, in front. */
function placeInFront(world, options) {
  const win = windowOf(world, 'own', options);
  world.places.add(win.webContents);
  world.focused = win;
  return win;
}

test('every command of the app is allowed, or left out with a reason', () => {
  const leftOut = COMMANDS.map(({ id }) => [id, whyRefused(command(id))]).filter(([, why]) => why !== null);
  for (const [id, why] of leftOut) assert.match(why, /^It [a-z].+\.$/, id);
  // What starts, resumes, makes, stops or changes something.
  assert.deepEqual(leftOut.map(([id]) => id).sort(), ['archive', 'close-pane', 'dictate', 'fork', 'new', 'new-claude-session', 'new-codex-session', 'new-opencode-session', 'new-terminal', 'project-note', 'split-down', 'split-right', 'star', 'stop', 'unread']);
});

test('nothing that is not in the list', () => {
  for (const asked of [command('delete-everything'), command('constructor'), { kind: 'tab', tab: 'secrets' }, { kind: 'project', projectId: 'p1', tab: 'x' }, { kind: 'settings', page: 'toString' }]) assert.equal(whyRefused(asked), NO_SUCH);
  for (const asked of [
    { kind: 'tab', tab: 'git' },
    { kind: 'project', projectId: 'p1' },
    { kind: 'project', projectId: 'p1', tab: 'plan' },
    { kind: 'session', sessionId: 's1' },
    { kind: 'file', projectId: 'p1', folder: '/work/p1', path: 'src/index.ts' },
    { kind: 'settings' },
    ...Object.keys(SETTINGS_PAGES).map((page) => ({ kind: 'settings', page })),
  ])
    assert.equal(whyRefused(asked), null);
});

test('the tabs of a project are those that open in a window; its note is no tab, and a window has its sessions in a tab of its own', () => {
  assert.deepEqual(new Set([...PROJECT_TABS, 'note', 'sessions']), new Set([...PROJECT_WINDOW_TABS, 'session']));
});

test('a refused command reaches no window', async () => {
  const world = appOf();
  assert.deepEqual(await world.run(command('stop')), { outcome: 'refused', why: 'It stops a session.' });
  assert.deepEqual(await world.run(command('new-terminal')), { outcome: 'refused', why: 'It starts a terminal.' });
  assert.deepEqual(await world.run({ kind: 'settings', page: 'x' }), { outcome: 'refused', why: NO_SUCH });
  assert.deepEqual(world.main.asked, []);
});

test('the user is in another app: the main window does it, and comes forward', async () => {
  const world = appOf();
  assert.deepEqual(await world.run(command('new-menu')), { outcome: 'done' });
  assert.deepEqual(world.main.asked, [['app-command-asked', command('new-menu')]]);
  assert.deepEqual(world.raised, ['main']);
});

test('the window the user is in does it, and stays where it is', async () => {
  const world = appOf();
  world.focused = world.main;
  assert.deepEqual(await world.run(command('messages')), { outcome: 'done' });
  const own = placeInFront(world);
  await world.run(command('rename'));
  await world.run({ kind: 'tab', tab: 'git' });
  assert.deepEqual(
    own.asked.map(([, asked]) => asked),
    [command('rename'), { kind: 'tab', tab: 'git' }],
  );
  assert.equal(world.main.asked.length, 1);
  assert.deepEqual(world.raised, []);
});

test('what only the main window has is done there, and in the main window too when a window with no place is in front', async () => {
  const world = appOf();
  const own = placeInFront(world);
  const inMain = [command('settings'), command('tab-plans'), command('session-overview'), { kind: 'settings', page: 'agents' }, { kind: 'project', projectId: 'p1' }, { kind: 'session', sessionId: 's1' }];
  for (const asked of inMain) assert.deepEqual(await world.run(asked), { outcome: 'done' });
  world.places.clear();
  await world.run(command('new-menu'));
  assert.deepEqual(own.asked, []);
  assert.deepEqual(
    world.main.asked.map(([, asked]) => asked),
    [...inMain, command('new-menu')],
  );
  assert.deepEqual(
    world.raised,
    Array.from({ length: 7 }, () => 'main'),
  );
});

test('done in the sidebar that has a window of its own: the main window does not come over it', async () => {
  const world = appOf({ main: { isDone: 'in-sidebar' } });
  const sidebar = { name: 'sidebar', webContents: {}, isDestroyed: () => false };
  // The user is in the sidebar already, in the main window, or in another app.
  for (const focused of [sidebar, world.main, null]) {
    world.focused = focused;
    assert.deepEqual(await world.run(command('search')), { outcome: 'done' });
  }
  assert.deepEqual(world.raised, []);
  assert.equal(world.main.asked.length, 3);
});

test('what opens in the main window from the detached sidebar brings it forward', async () => {
  const world = appOf();
  world.focused = { name: 'sidebar', webContents: {}, isDestroyed: () => false };
  assert.deepEqual(await world.run(command('settings')), { outcome: 'done' });
  assert.deepEqual(world.raised, ['main']);
});

test('the page is told until when it may begin: well before the wait for its answer ends', async () => {
  const world = appOf({ answerMs: 1000 });
  const before = Date.now();
  await world.run(command('settings'));
  assert.ok(world.main.until >= before + 500 && world.main.until <= Date.now() + 500);
});

test('a command that shows a window of its own leaves it in front', async () => {
  const world = appOf({
    main: {
      during: () => {
        world.focused = { name: 'new' };
      },
    },
  });
  assert.deepEqual(await world.run(command('session-window')), { outcome: 'done' });
  assert.deepEqual(world.raised, []);
});

test('nothing to do it on: said, and no window comes forward', async () => {
  const world = appOf({ main: { isDone: false } });
  assert.deepEqual(await world.run(command('project-git')), { outcome: 'no-place' });
  assert.deepEqual(world.raised, []);
  world.main.isGone = true;
  assert.deepEqual(await world.run(command('settings')), { outcome: 'no-place' });
  world.main = null;
  assert.deepEqual(await world.run(command('settings')), { outcome: 'no-place' });
});

test('a window that closes with its answer does not come forward', async () => {
  const world = appOf({
    main: {
      during: () => {
        world.main.isGone = true;
      },
    },
  });
  assert.deepEqual(await world.run(command('settings')), { outcome: 'done' });
  assert.deepEqual(world.raised, []);
});

test('only the page that was asked answers, once; one that does not is not waited for long', async () => {
  const world = appOf({ main: { isDone: null }, answerMs: 40 });
  const waiting = world.run(command('settings'));
  world.answer({ sender: {} }, world.main.lastId, true);
  assert.deepEqual(await waiting, { outcome: 'no-place' });
  world.answer({ sender: world.main.webContents }, world.main.lastId, true); // Too late: nobody waits.
  const next = world.run(command('settings'));
  world.answer({ sender: world.main.webContents }, world.main.lastId, 'yes');
  assert.deepEqual(await next, { outcome: 'no-place' }, 'only what the page may say is done');
});

test('the terminal of Axiboard Server is no page, and answers a command by its number', async () => {
  for (const [said, outcome] of [
    [true, 'done'],
    ['in-sidebar', 'done'],
    ['yes', 'no-place'],
  ]) {
    const world = appOf({ main: { isDone: null } });
    const running = world.run(command('commands'));
    world.commands.answer(world.main.lastId + 1, true);
    world.commands.answer(world.main.lastId, said);
    assert.deepEqual(await running, { outcome }, String(said));
  }
});
