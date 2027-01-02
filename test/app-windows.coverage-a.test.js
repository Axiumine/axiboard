// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands window and the pull request's web window (src/main/app/commands-window.ts, web-window.ts) over fake windows.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createCommandsWindow } = require(srcPaths.file('src/main/app/commands-window.ts'));
const { createWebWindow } = require(srcPaths.file('src/main/app/web-window.ts'));

function windowFactory() {
  const created = [];
  const createPageWindow = (kind, spec, options) => {
    const win = new EventEmitter();
    Object.assign(win, {
      kind,
      spec,
      options,
      sent: [],
      destroyed: false,
      loaded: null,
      isDestroyed() {
        return win.destroyed;
      },
      loadFile(file, opts) {
        win.loaded = [file, opts.query];
      },
      webContents: { send: (...args) => win.sent.push(args) },
    });
    created.push(win);
    return win;
  };
  return { created, createPageWindow };
}

function commands() {
  const { created, createPageWindow } = windowFactory();
  const handlers = new Map();
  const sinks = [];
  const forward = [];
  const made = createCommandsWindow(
    { handle: (channel, fn) => handlers.set(channel, fn) },
    (sink) => sinks.push(sink),
    () => ({
      bringForward: (win) => forward.push(win),
      createPageWindow,
      appPaths: { page: (name) => `/out/${name}` },
    }),
  );
  return { ...made, created, handlers, sink: sinks[0], forward };
}

test('the Commands palette opens in a window for one session, titled and with the CLI it runs', () => {
  const c = commands();
  assert.equal(c.openCommandsWindow({ sessionId: ' s1 ', title: '  My   session\n', runtime: 'codex', type: 'agent', cli: '' }), true);
  const [win] = c.created;
  assert.equal(win.spec.title, 'Commands · My session');
  assert.equal(win.options.offset, 0);
  assert.deepEqual(win.loaded, ['/out/commands.html', { session: 's1', title: 'My session', runtime: 'codex', type: 'agent' }]);
  assert.equal(c.openCommandsWindow({ sessionId: 's2' }), true);
  assert.equal(c.created[1].spec.title, 'Commands');
  assert.equal(c.created[1].options.offset, 24);
  assert.deepEqual(c.created[1].loaded[1], { session: 's2', title: '' });
  assert.equal(c.handlers.get('open-commands-window')(null, { sessionId: 's3', title: 7, runtime: 5 }), true);
});

test('a session that has a window gets it brought forward; a destroyed one is replaced', () => {
  const c = commands();
  c.openCommandsWindow({ sessionId: 's1' });
  assert.equal(c.openCommandsWindow({ sessionId: 's1' }), true);
  assert.deepEqual(c.forward, [c.created[0]]);
  c.created[0].destroyed = true;
  c.openCommandsWindow({ sessionId: 's1' });
  assert.equal(c.created.length, 2);
});

test('no session id, or none that is text, opens nothing', () => {
  const c = commands();
  for (const info of [null, undefined, {}, { sessionId: 5 }, { sessionId: '   ' }]) assert.equal(c.openCommandsWindow(info), false);
  assert.equal(c.created.length, 0);
});

test('a closed Commands window is forgotten, unless another one has taken its session', () => {
  const c = commands();
  c.openCommandsWindow({ sessionId: 's1' });
  c.created[0].emit('closed');
  assert.equal(c.commandsWindows.size, 0);
  c.openCommandsWindow({ sessionId: 's1' });
  c.commandsWindows.set('s1', { other: true });
  c.created[1].emit('closed');
  assert.equal(c.commandsWindows.size, 1, 'the entry belongs to another window now');
});

test('the busy state and notices of a session reach the Commands windows that are still there', () => {
  const c = commands();
  c.openCommandsWindow({ sessionId: 's1' });
  c.openCommandsWindow({ sessionId: 's2' });
  c.created[1].destroyed = true;
  c.sink('cli-busy-state', ['s1', true]);
  c.sink('terminal-data', ['x']);
  assert.deepEqual(c.created[0].sent, [['cli-busy-state', 's1', true]]);
  assert.deepEqual(c.created[1].sent, []);
});

function web(isWebPageUrl = () => true, isLocalPageUrl = () => false) {
  const { created, createPageWindow } = windowFactory();
  const handlers = new Map();
  const forward = [];
  const made = createWebWindow({ handle: (channel, fn) => handlers.set(channel, fn) }, () => ({
    webPage: { isWebPageUrl, isLocalPageUrl },
    bringForward: (win) => forward.push(win),
    createPageWindow,
    appPaths: { page: (name) => `/out/${name}` },
  }));
  return { ...made, created, handlers, forward };
}

test('a page opens in a window of its own, titled by the page or GitHub, a little lower for each', () => {
  const w = web();
  assert.equal(w.openWebWindow('https://github.com/a/b/pull/1', '  Fix   the\nparser '), true);
  assert.equal(w.openWebWindow('https://github.com/a/b/pull/2', null), true);
  assert.deepEqual(
    w.created.map((win) => [win.spec.title, win.options.offset]),
    [
      ['Fix the parser', 0],
      ['GitHub', 24],
    ],
  );
  assert.deepEqual(w.created[0].loaded, ['/out/web-window.html', { url: 'https://github.com/a/b/pull/1', title: 'Fix the parser' }]);
  assert.equal(w.handlers.get('open-web-window')(null, 'https://github.com/a/b/pull/3', 'x'), true);
});

test('the same address brings its window forward, a destroyed window or another address does not', () => {
  const w = web();
  w.openWebWindow('https://github.com/a/b/pull/1', 'one');
  assert.equal(w.openWebWindow('https://github.com/a/b/pull/1', 'one'), true);
  assert.deepEqual(w.forward, [w.created[0]]);
  w.created[0].destroyed = true;
  w.openWebWindow('https://github.com/a/b/pull/1', 'one');
  assert.equal(w.created.length, 2);
  w.openWebWindow('https://github.com/a/b/pull/9', 'nine');
  assert.equal(w.created.length, 3);
  w.created[2].emit('closed');
  assert.equal(w.webWindows.has(w.created[2]), false);
});

test('a page that a session serves on this computer opens in a window too', () => {
  const w = web(
    () => false,
    (url) => url === 'http://localhost:4780/',
  );
  assert.equal(w.openWebWindow('http://localhost:4780/', 'localhost:4780'), true);
  assert.equal(w.openWebWindow('http://192.168.1.5:4780/', 'x'), false);
  assert.deepEqual(w.created[0].loaded, ['/out/web-window.html', { url: 'http://localhost:4780/', title: 'localhost:4780' }]);
});

test('an address that is not a web page opens nothing', () => {
  const w = web((url) => url !== 'file:///etc/passwd');
  assert.equal(w.openWebWindow('file:///etc/passwd', 'x'), false);
  assert.equal(w.created.length, 0);
});
