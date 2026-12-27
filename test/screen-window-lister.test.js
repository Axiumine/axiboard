// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The process that reads the windows, and the app's side of it
// (src/main/screen/window-server.ts, window-lister.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('../testing/paths');
const { fakeX11 } = require('../testing/fake-x11');

const { ANSWER_MS, IDLE_MS, WindowLister } = require(srcPaths.file('src/main/screen/window-lister'));
const { readerFor, serveWindows } = require(srcPaths.file('src/main/screen/window-server'));

const FIREFOX = { id: '7', app: 'Firefox', title: 'News', pid: 40, area: { x: 1, y: 2, width: 3, height: 4 } };

/** Both sides, joined: `read` is what the process does when it is asked. */
function world(read = () => [FIREFOX]) {
  const children = [];
  const fork = () => {
    const child = new EventEmitter();
    const server = new EventEmitter();
    Object.assign(child, {
      killed: false,
      isDeaf: false,
      kill: () => {
        child.killed = true;
        child.emit('exit');
        return true;
      },
    });
    child.postMessage = (message) => {
      if (!child.isDeaf) queueMicrotask(() => server.emit('message', message));
    };
    serveWindows(
      {
        onMessage: (hear) => {
          server.on('message', hear);
        },
        postMessage: (message) => {
          child.emit('message', message);
        },
      },
      read,
    );
    children.push(child);
    return child;
  };
  return { lister: new WindowLister({ fork }), children };
}

test('the windows are those the process reads, and one process does for many times', async () => {
  const { lister, children } = world();
  assert.deepEqual(await Promise.all([lister.list(), lister.list()]), [[FIREFOX], [FIREFOX]]);
  assert.deepEqual(await lister.list(), [FIREFOX]);
  assert.equal(children.length, 1);
  lister.stop();
  assert.equal(children[0].killed, true);
});

test('what the process cannot read is an error for who asked', async () => {
  const { lister } = world(() => {
    throw new Error('There is no X11 display');
  });
  await assert.rejects(lister.list(), /There is no X11 display/);
  lister.stop();
});

test('a process that falls is an error too, and the next time there is another', async () => {
  const { lister, children } = world();
  const asked = lister.list();
  children[0].isDeaf = true;
  children[0].emit('exit');
  await assert.rejects(asked, /could not be read/);
  assert.deepEqual(await lister.list(), [FIREFOX]);
  assert.equal(children.length, 2);
  lister.stop();
});

test('one that does not answer is closed after a while', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { lister, children } = world();
  await lister.list();
  children[0].isDeaf = true;
  const asked = lister.list();
  t.mock.timers.tick(ANSWER_MS);
  await assert.rejects(asked, /could not be read/);
  assert.equal(children[0].killed, true);
});

test('one with nothing to do is closed after a while', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { lister, children } = world();
  await lister.list();
  t.mock.timers.tick(IDLE_MS - 1);
  assert.equal(children[0].killed, false);
  t.mock.timers.tick(1);
  assert.equal(children[0].killed, true);
  lister.stop();
});

test('an answer that is not one is not taken for a screen without windows', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { lister, children } = world();
  await lister.list();
  children[0].isDeaf = true;
  const asked = lister.list();
  for (const message of [null, { id: 2 }, { id: 2, windows: 'none' }, { id: 2, windows: [{ id: '7' }] }, { id: 99, windows: [] }]) children[0].emit('message', message);
  t.mock.timers.tick(ANSWER_MS);
  await assert.rejects(asked, /could not be read/);
});

test('each system has its reader, made at the first question', () => {
  const opened = [];
  const koffi = {
    load: (name) => {
      opened.push(name);
      throw new Error('no library');
    },
  };
  const linux = readerFor(
    'linux',
    () => koffi,
    () => [],
  );
  const windows = readerFor(
    'win32',
    () => koffi,
    () => [],
  );
  assert.deepEqual(opened, []);
  assert.throws(linux, /no library/);
  assert.throws(windows, /no library/);
  assert.deepEqual(opened, ['libX11.so.6', 'user32.dll']);
});

test('on Linux each window says what its program is for in the menus: a terminal that nobody listed is known by it', () => {
  const window = (app) => ({ properties: { WM_CLASS: `${app}\0${app}\0`, _NET_WM_NAME: app }, area: FIREFOX.area });
  const { koffi } = fakeX11({ root: { _NET_CLIENT_LIST_STACKING: [2, 3] }, windows: { 2: window('Gimp'), 3: window('foozle') } });
  const read = readerFor(
    'linux',
    () => koffi,
    (app) => (app === 'foozle' ? ['System', 'TerminalEmulator'] : []),
  );
  assert.deepEqual(
    read().map(({ app, categories }) => [app, categories]),
    [
      ['foozle', ['System', 'TerminalEmulator']],
      ['Gimp', []],
    ],
  );
});
