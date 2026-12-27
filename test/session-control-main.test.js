// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How main.js connects Axiboard's tools. Its own code is cut from the file
// and run as written: first when the server starts and stops, and what happens
// to its port and its tokens; then, under Electron because db.js needs it, the
// core over the real database and modules, with every tool used over HTTP.
const srcPaths = require('../testing/paths');
const { opened, lastServer, test, within, PORT, soon, createStore, loadApp } = require('./helpers/session-control-main-app');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { lowPort } = require('./helpers/low-port');
const net = require('node:net');
const { inspect } = require('node:util');

const { emit } = require(srcPaths.file('broadcast'));
const { createControlTokens } = require(srcPaths.file('session-control-tokens'));
const { createMcpHttpServer } = require(srcPaths.file('session-control-mcp'));

// That a server stopped is asked of the server itself, not of its port: a port that is let go belongs to whoever asks
// for one next, and other test files and other runners ask at any moment on the same computer.

const portOf = (app) => Number(new URL(app.url()).port);

/** A port that another program listens on until the test ends. */
async function takenPort() {
  const other = net.createServer((socket) => socket.destroy());
  opened.add(other);
  other.listen(0, '127.0.0.1');
  await within(once(other, 'listening'), 'the other program listens');
  return other.address().port;
}

test('before the app starts, the server does not run and its promise can be waited for', async (t) => {
  const app = loadApp(t);
  assert.equal(await app.ready(), undefined);
  assert.equal(app.url(), '');
  assert.deepEqual(app.steps, []);
});

test("the core hears the app's events before any kept session is picked up", async (t) => {
  const app = loadApp(t);
  app.atEngineStart = () => {
    emit('session-forked', 'old', 'new');
    emit('terminal-data', 'new', 'text');
  };
  app.becomeReady();
  assert.deepEqual(JSON.parse(JSON.stringify(app.events)), [
    ['session-forked', ['old', 'new']],
    ['terminal-data', ['new', 'text']],
  ]);
});

test('the server starts only once the kept sessions are known, and the window already waits for it', async (t) => {
  const app = loadApp(t);
  app.becomeReady();
  assert.deepEqual(app.steps, ['engine', 'window']);
  let isReady = false;
  app.promise().then(() => {
    isReady = true;
  });
  assert.equal(app.atWindow, app.promise());
  for (let i = 0; i < 5; i++) await soon();
  assert.deepEqual([isReady, app.url(), app.steps, app.settled], [false, '', ['engine', 'window'], []]);

  app.engine.resolve();
  await app.ready();
  assert.match(app.url(), /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  assert.deepEqual(app.steps.slice(2, 3), [['start', 0]]);
  assert.deepEqual([app.errors, app.settled], [[], [null]], 'the launches are settled once, with the ids herdr-core kept: unknown here');
});

test('the first start saves its port and deletes nothing', async (t) => {
  const app = await loadApp(t).launch();
  assert.deepEqual(app.steps.slice(2), [
    ['start', 0],
    ['saved', PORT, portOf(app)],
  ]);
  assert.deepEqual([...app.store.settings], [[PORT, portOf(app)]]);
  assert.deepEqual(await app.callWith(app.tokens.issue('s1')), [200, 's1']);
  assert.deepEqual(app.errors, []);
});

// The port is one the app had saved, below the ones the system gives away: between the two starts no other program on
// the computer is handed it.
test('on the same port again, nothing is saved or deleted, and the tokens still work', async (t) => {
  const port = await lowPort();
  const first = await loadApp(t, { store: createStore(port) }).launch();
  assert.equal(portOf(first), port);
  const token = first.tokens.issue('s1');
  const server = lastServer();
  assert.deepEqual([server.listening, server.address().port], [true, port]);
  assert.equal(first.quit(), false);
  assert.equal(server.listening, false);

  const second = await loadApp(t, { store: first.store }).launch();
  assert.equal(portOf(second), port);
  assert.deepEqual(second.steps.slice(2), [['start', port]]);
  assert.deepEqual(await second.callWith(token), [200, 's1']);
});

test('on another port, every hash is deleted and then the port is saved, before any request', async (t) => {
  const taken = await takenPort();
  const store = createStore(taken);
  const tokens = createControlTokens({ db: { setControlTokenHash: (id, hash) => store.hashes.set(id, hash) } });
  const old = ['s1', 's2'].map(tokens.issue);

  // The first thing that happens once the server listens, apart from what the app does at once.
  let app;
  const makeServer = (deps) => {
    const server = createMcpHttpServer(deps);
    return {
      ...server,
      start(port) {
        const started = server.start(port);
        started.then(() => {
          setImmediate(() => app.steps.push('anything else'));
        });
        return started;
      },
    };
  };
  app = loadApp(t, { store, makeServer });
  await app.launch();
  await soon();
  await soon();
  const port = portOf(app);
  assert.notEqual(port, taken);
  assert.deepEqual(app.steps.slice(2), [['start', taken], 'hashes deleted', ['saved', PORT, port], 'anything else']);
  for (const token of old) assert.deepEqual(await app.callWith(token), [401, null]);
  const token = app.tokens.issue('s1');
  assert.deepEqual(await app.callWith(token), [200, 's1']);
  assert.deepEqual(await app.callWith(old[0]), [401, null]);
  assert.deepEqual(app.errors, []);
  // The new port is the saved one now. Wait a turn: fetch must see the old server's connections close first.
  app.quit();
  await soon();
  const next = await loadApp(t, { store }).launch();
  assert.deepEqual(next.steps.slice(2), [['start', port]]);
  assert.deepEqual(await next.callWith(token), [200, 's1']);
});

/** A server that says it listens on the port it was asked for, or on `free` when that is 0. */
function obedientServer(free = 50_000) {
  let port = null;
  return () => ({
    start: async (wanted) => {
      port = wanted || free;
      return port;
    },
    stop: async () => {
      port = null;
    },
    url: () => (port ? `http://127.0.0.1:${port}/mcp` : ''),
  });
}

test('a saved value that is not a port counts as no saved port', async (t) => {
  for (const saved of [null, 0, -1, 65536, 1.5, 1e9, '47000', '', true, {}, [47000], Number.NaN, Infinity]) {
    const store = createStore(saved);
    store.hashes.set('s1', 'hash');
    const app = await loadApp(t, { store, makeServer: obedientServer() }).launch();
    assert.deepEqual(
      app.steps.slice(2),
      [
        ['start', 0],
        ['saved', PORT, 50_000],
      ],
      inspect(saved),
    );
    assert.deepEqual([...store.hashes], [['s1', 'hash']], inspect(saved));
  }
  for (const saved of [1, 1024, 65535]) {
    const app = await loadApp(t, { store: createStore(saved), makeServer: obedientServer() }).launch();
    assert.deepEqual(app.steps.slice(2), [['start', saved]], String(saved));
  }
});

test('when the server cannot start, nothing is saved or deleted, and the app goes on', async (t) => {
  const cause = Object.assign(new Error('listen EMFILE'), { code: 'EMFILE' });
  const noServer = () => ({
    start: async () => {
      throw cause;
    },
    stop: async () => {},
    url: () => '',
  });
  for (const saved of [undefined, 47_000]) {
    const store = createStore(saved);
    store.hashes.set('s1', 'hash');
    const app = await loadApp(t, { store, makeServer: noServer }).launch();
    assert.equal(app.url(), '');
    assert.equal(app.errors.length, 1);
    assert.equal(app.errors[0].at(-1), cause);
    assert.deepEqual([...store.settings], saved === undefined ? [] : [[PORT, saved]]);
    assert.deepEqual([...store.hashes], [['s1', 'hash']]);
    assert.ok(!app.steps.includes('hashes deleted'));
    assert.equal(app.quit(), false);
  }
});

test('when the kept sessions or the saved port cannot be read, the server does not start, and the app goes on', async (t) => {
  const engineFails = loadApp(t);
  engineFails.becomeReady();
  engineFails.engine.reject(new Error('no engine'));
  assert.equal(await engineFails.ready(), undefined);

  const readFails = await loadApp(t, {
    fails: {
      readPort() {
        throw new Error('database is locked');
      },
    },
  }).launch();
  for (const app of [engineFails, readFails]) {
    assert.equal(app.url(), '');
    assert.equal(app.errors.length, 1);
    assert.equal(
      app.steps.some(([step]) => step === 'start' || step === 'saved'),
      false,
    );
  }
});

test('a server whose old tokens cannot be deleted, or whose port cannot be saved, does not stay open', async (t) => {
  const cause = new Error('database is locked');
  const fail = () => {
    throw cause;
  };
  // [what fails, with a saved port, what happened before it]
  const cases = [
    [{ deleteHashes: fail }, true, []],
    [{ savePort: fail }, true, ['hashes deleted']],
    [{ savePort: fail }, false, []],
  ];
  for (const [fails, hasPort, before] of cases) {
    const saved = hasPort ? await takenPort() : undefined;
    const store = createStore(saved);
    let listened = null;
    let opening = null; // the HTTP server, taken while it still listens
    const makeServer = (deps) => {
      const server = createMcpHttpServer(deps);
      return {
        ...server,
        start: async (port) => {
          listened = await server.start(port);
          opening = lastServer();
          return listened;
        },
      };
    };
    const app = await loadApp(t, { store, makeServer, fails }).launch();
    const what = JSON.stringify([Object.keys(fails), hasPort]);
    assert.deepEqual(app.steps.slice(2), [['start', saved ?? 0], ...before, 'stop'], what);
    assert.equal(app.url(), '', what);
    assert.deepEqual([...store.settings], hasPort ? [[PORT, saved]] : [], what);
    assert.deepEqual(
      app.errors.map((entry) => entry.at(-1)),
      [cause],
      what,
    );
    assert.ok(listened > 0);
    assert.equal(opening.listening, false, what);
  }
});

test('a quit stops the server for good', async (t) => {
  const app = await loadApp(t).launch();
  const port = portOf(app);
  const server = lastServer();
  assert.deepEqual([server.listening, server.address().port], [true, port]);
  assert.equal(app.quit(), false);
  assert.equal(app.url(), '');
  assert.equal(server.listening, false);
  const steps = [...app.steps];
  assert.equal(steps.at(-1), 'stop');
  assert.equal(app.quit(), false, 'it may come again');
  assert.deepEqual(app.store.settings.get(PORT), port);
  assert.equal(app.url(), '');
  assert.deepEqual(app.errors, []);
});
