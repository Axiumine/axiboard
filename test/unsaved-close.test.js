// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What holds a window or the app while there is text that would be lost
// (src/main/app/unsaved-close.ts): drafts that could not be written, and the
// untitled windows.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { UnsavedClose } = require(paths.file('src/main/app/unsaved-close.ts'));

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function setup() {
  const app = Object.assign(new EventEmitter(), {
    quits: 0,
    quit() {
      app.quits += 1;
    },
  });
  const world = { app, asked: [], answer: 0, failed: [], unsaved: false, settles: true, stays: 0, heard: [], mainWindow: null, ipcMain: new EventEmitter() };
  world.close = new UnsavedClose({
    app,
    drafts: { failed: () => world.failed },
    stay: () => {
      world.stays += 1;
    },
    mainWindow: () => world.mainWindow,
    windowOf: (contents) => contents.win ?? null,
    ipcMain: world.ipcMain,
    dialog: {
      showMessageBoxSync: (...args) => {
        world.asked.push(args);
        return world.answer;
      },
    },
    untitled: {
      anyUnsaved: () => world.unsaved,
      settle: async () => {
        world.unsaved = !world.settles;
        return world.settles;
      },
      hear: (contents) => world.heard.push(contents),
    },
  });
  world.event = () => {
    const event = {
      defaultPrevented: false,
      preventDefault() {
        event.defaultPrevented = true;
      },
    };
    return event;
  };
  return world;
}

test('every page is heard for the new file shortcut', () => {
  const world = setup();
  const contents = new EventEmitter();
  world.app.emit('web-contents-created', {}, contents);
  assert.deepEqual(world.heard, [contents]);
});

test('a window that holds because its draft could not be written is asked about', () => {
  const world = setup();
  const win = { isDestroyed: () => false };
  const contents = Object.assign(new EventEmitter(), { win, type: 'window', getType: () => contents.type });
  world.app.emit('web-contents-created', {}, contents);
  const stays = world.event();
  contents.emit('will-prevent-unload', stays);
  assert.deepEqual([stays.defaultPrevented, world.stays, world.asked[0][0]], [false, 1, win]);
  world.answer = 1;
  const goes = world.event();
  contents.emit('will-prevent-unload', goes);
  assert.equal(goes.defaultPrevented, true);
  // A web page shown in the app keeps its own question.
  contents.type = 'webview';
  contents.emit('will-prevent-unload', world.event());
  assert.equal(world.asked.length, 2);
});

test('nothing unsaved: the app quits', () => {
  const world = setup();
  const event = world.event();
  assert.equal(world.close.mayQuit(event), true);
  assert.deepEqual([event.defaultPrevented, world.asked.length, world.stays], [false, 0, 0]);
});

test('drafts that could not be written are asked about once, over the main window or over none', () => {
  const world = setup();
  world.failed = ['/notes.md'];
  const stays = world.event();
  assert.equal(world.close.mayQuit(stays), false);
  assert.deepEqual([stays.defaultPrevented, world.stays, world.asked[0].length], [true, 1, 1]);
  world.answer = 1;
  world.mainWindow = { isDestroyed: () => false };
  assert.equal(world.close.mayQuit(world.event()), true);
  assert.equal(world.asked[1][0], world.mainWindow);
  assert.equal(world.close.mayQuit(world.event()), true);
  assert.equal(world.asked.length, 2);
  // Agreed to for good: the windows go too.
  const contents = Object.assign(new EventEmitter(), { getType: () => 'window' });
  world.app.emit('web-contents-created', {}, contents);
  const goes = world.event();
  contents.emit('will-prevent-unload', goes);
  assert.deepEqual([goes.defaultPrevented, world.asked.length], [true, 2]);
});

test('an unsaved untitled file holds the quit; once settled, the app quits', async () => {
  const world = setup();
  world.unsaved = true;
  const event = world.event();
  assert.equal(world.close.mayQuit(event), false);
  assert.deepEqual([event.defaultPrevented, world.stays, world.app.quits], [true, 1, 0]);
  await soon();
  assert.equal(world.app.quits, 1);
  assert.equal(world.close.mayQuit(world.event()), true);

  world.unsaved = true;
  world.settles = false;
  world.close.mayQuit(world.event());
  await soon();
  assert.equal(world.app.quits, 1, 'cancelled: the app stays');
});

test('the main window closes once the untitled files are settled', async () => {
  const world = setup();
  const win = Object.assign(new EventEmitter(), {
    closes: 0,
    gone: false,
    isDestroyed: () => win.gone,
    close() {
      win.closes += 1;
    },
  });
  world.close.hold(win);
  const free = world.event();
  win.emit('close', free);
  assert.equal(free.defaultPrevented, false);

  world.unsaved = true;
  const held = world.event();
  win.emit('close', held);
  assert.equal(held.defaultPrevented, true);
  await soon();
  assert.equal(win.closes, 1);

  // Only hidden (remote access on): nothing closes, nothing is asked.
  world.unsaved = true;
  const hidden = {
    defaultPrevented: true,
    preventDefault() {
      assert.fail('already held');
    },
  };
  win.emit('close', hidden);
  await soon();
  assert.equal(win.closes, 1);

  world.settles = false;
  win.emit('close', world.event());
  await soon();
  assert.equal(win.closes, 1, 'cancelled: the window stays');

  world.settles = true;
  win.emit('close', world.event());
  win.gone = true;
  await soon();
  assert.equal(win.closes, 1, 'gone meanwhile');
});

test('an update waits for the untitled files', async () => {
  const world = setup();
  let installs = 0;
  const install = () => {
    installs += 1;
  };
  await world.close.thenInstall(install);
  assert.equal(installs, 1);
  world.unsaved = true;
  world.settles = false;
  await world.close.thenInstall(install);
  assert.equal(installs, 1);
});
