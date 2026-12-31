// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How main.js stops the server of the tools on a quit, and what it connects it with.
const srcPaths = require('../testing/paths');
const { LIMIT, test, main, cut, PORT, soon, createStore, loadApp } = require('./helpers/session-control-main-app');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createMcpHttpServer } = require(srcPaths.file('session-control-mcp'));

async function until(condition, what) {
  const deadline = Date.now() + LIMIT;
  while (!condition()) {
    assert.ok(Date.now() < deadline, `not in time: ${what}`);
    await soon();
  }
}

test("a start removes the old launch folders of OpenCode's sessions, and a quit closes its connections", async (t) => {
  const app = loadApp(t);
  app.becomeReady();
  assert.deepEqual(app.opencode, { removedOld: 0, closed: 0 }, 'not before the kept sessions are known');
  app.engine.resolve();
  await app.ready();
  assert.deepEqual(app.opencode, { removedOld: 1, closed: 0 });
  assert.equal(app.quit(), false);
  assert.deepEqual(app.opencode, { removedOld: 1, closed: 1 });
});

test('neither a quit nor the promise waits for a server that never closes', async (t) => {
  const never = new Promise(() => {});
  const fail = () => {
    throw new Error('database is locked');
  };
  const serverThat = (start) => () => ({ start, stop: () => never, url: () => '' });

  const running = await loadApp(t, { makeServer: serverThat(async () => 50_000) }).launch();
  assert.equal(running.quit(), false);
  assert.equal(running.steps.at(-1), 'stop');

  const portNotSaved = await loadApp(t, { makeServer: serverThat(async () => 50_000), fails: { savePort: fail } }).launch();
  const notStarted = await loadApp(t, { makeServer: serverThat(async () => fail()) }).launch();
  for (const app of [portNotSaved, notStarted]) assert.deepEqual([app.steps.at(-1), app.errors.length], ['stop', 1]);

  const starting = Promise.withResolvers();
  const quitting = loadApp(t, { makeServer: serverThat(() => starting.promise) });
  quitting.becomeReady();
  quitting.engine.resolve();
  await until(() => quitting.steps.some(([step]) => step === 'start'), 'the server is told to start');
  assert.equal(quitting.quit(), false);
  starting.resolve(50_000);
  await quitting.ready();
});

test('after a quit, a server that was waiting for the kept sessions never starts', async (t) => {
  for (const settle of ['resolve', 'reject']) {
    const app = loadApp(t);
    app.becomeReady();
    assert.equal(app.quit(), false);
    // Something else keeps the app open after all (will-prevent-unload).
    app.context.appIsQuitting = false;
    app.engine[settle](new Error('the engine closed'));
    await app.ready();
    await soon();
    assert.equal(app.url(), '');
    assert.equal(
      app.steps.some(([step]) => step === 'start'),
      false,
      settle,
    );
    assert.deepEqual(app.errors, [], settle);
  }
});

test('a quit while the server starts stops it, saves nothing and deletes nothing', async (t) => {
  for (const outcome of ['starts', 'fails']) {
    const starting = Promise.withResolvers();
    let port = null;
    const makeServer = () => ({
      start: async () => {
        port = await starting.promise;
        return port;
      },
      stop: async () => {
        port = null;
      }, // too early for a server that does not know its port yet
      url: () => (port ? `http://127.0.0.1:${port}/mcp` : ''),
    });
    const store = createStore(47_000);
    store.hashes.set('s1', 'hash');
    const app = loadApp(t, { store, makeServer });
    app.becomeReady();
    app.engine.resolve();
    await until(() => app.steps.some(([step]) => step === 'start'), 'the server is told to start');
    assert.equal(app.quit(), false);
    if (outcome === 'starts') starting.resolve(47_001);
    else starting.reject(new Error('stopped'));
    await app.ready();
    assert.equal(app.url(), '', outcome);
    assert.deepEqual([...store.settings], [[PORT, 47_000]], outcome);
    assert.deepEqual([...store.hashes], [['s1', 'hash']], outcome);
    assert.deepEqual(app.errors, [], 'a quit is not an error');
  }
});

test('a quit right after the real server was told to start keeps it from listening', async (t) => {
  const store = createStore();
  let app;
  let outcome = null;
  const makeServer = (deps) => {
    const server = createMcpHttpServer(deps);
    return {
      ...server,
      start(port) {
        const started = server.start(port);
        started.then(
          () => {
            outcome = 'started';
          },
          () => {
            outcome = 'stopped';
          },
        );
        app.quit();
        return started;
      },
    };
  };
  app = loadApp(t, { store, makeServer });
  await app.launch();
  await soon();
  assert.equal(outcome, 'stopped');
  assert.equal(app.url(), '');
  assert.deepEqual([...store.settings], []);
  assert.deepEqual(app.errors, []);
});

test('a quit that the user cancels leaves the server as it was', async (t) => {
  const running = await loadApp(t).launch();
  const token = running.tokens.issue('s1');
  const before = [...running.steps];
  assert.equal(running.quit({ unsaved: true }), true);
  assert.deepEqual(running.steps, before, 'nothing is stopped');
  assert.deepEqual(await running.callWith(token), [200, 's1']);
  // They quit again and accept to lose the text.
  running.closeAnyway = true;
  assert.equal(running.quit({ unsaved: true }), false);
  assert.equal(running.url(), '');

  const waiting = loadApp(t);
  waiting.becomeReady();
  assert.equal(waiting.quit({ unsaved: true }), true);
  waiting.engine.resolve();
  await waiting.ready();
  assert.deepEqual(await waiting.callWith(waiting.tokens.issue('s1')), [200, 's1'], 'it still starts');
});

test('only one place starts the server, and the events are connected while main.js loads', () => {
  const [wiring, server] = ['session-control-wiring', 'session-tools-server'].map((name) => srcPaths.read(`src/main/app/${name}.ts`));
  assert.deepEqual(
    [server.split('server.start('), main.split('sessionTools.server.start()'), main.split('const sessionTools = new SessionControlWiring(')].map((parts) => parts.length),
    [2, 2, 2],
    'called when Electron is ready; made once',
  );
  assert.ok(srcPaths.code('main.ts').includes('\nconst tools = bootSessionTools('), 'made while main.ts loads');
  const tools = cut("// --- Axiboard's tools for sessions (app/session-control-wiring.ts) ---", '\n  return {') + wiring + server;
  assert.doesNotMatch(tools, /remoteLocalMethods|webContents/, 'nothing for a phone; the window has the changes of sessions and what open_in_axiboard shows');
});

test("what the user types reaches the terminal and holds a squad's wake; the window asks for a session's squad story", () => {
  const handlers = {};
  const written = [];
  const typed = [];
  const context = vm.createContext({
    ipcMain: {
      on: (name, fn) => {
        handlers[name] = fn;
      },
      handle: (name, fn) => {
        handlers[name] = fn;
      },
    },
    activeSessions: new Map([
      [
        'temp',
        {
          realSessionId: 'real',
          exited: false,
          pty: {
            write: (data) => {
              written.push(['temp', data]);
            },
          },
        },
      ],
      [
        'plain',
        {
          exited: false,
          pty: {
            write: (data) => {
              written.push(['plain', data]);
            },
          },
        },
      ],
      [
        'ended',
        {
          exited: true,
          pty: {
            write: () => {
              throw new Error('it has ended');
            },
          },
        },
      ],
    ]),
    squadDelivery: {
      onUserInput: (id, data) => {
        typed.push([id, data]);
      },
    },
    sessionControl: { squadStory: (id) => (id === 's1' ? { file: '/Users/demo/data/squads/sq/story.md' } : { error: 'This session is not in a squad.' }) },
    // The registrations main.ts imports: ipc/terminals.ts's, ipc/squads.ts's, ipc/genui.ts's and app/squad-start.ts's.
    ...require('../testing/main-startup').startupImports(srcPaths),
  });
  // terminal-input is registered by main.js's register call for ipc/terminals.ts; get-squad-story follows open-terminal.
  vm.runInContext([cut('registerTerminalsIpc(ipcMain, {', '\n});\n') + '\n});\n', cut('// "Squad messages" in a session\'s menu', '// --- IPC: terminal-resize')].join('\n'), context);
  for (const [id, data] of [
    ['temp', 'ab'],
    ['plain', '\r'],
    ['ended', 'x'],
    ['nobody', 'x'],
  ])
    handlers['terminal-input'](null, id, data);
  assert.deepEqual(written, [
    ['temp', 'ab'],
    ['plain', '\r'],
  ]);
  assert.deepEqual(
    typed,
    [
      ['real', 'ab'],
      ['plain', '\r'],
    ],
    'under the id each session has now',
  );
  assert.deepEqual(handlers['get-squad-story'](null, 's1'), { file: '/Users/demo/data/squads/sq/story.md' });
  for (const id of [42, null, undefined]) assert.deepEqual(handlers['get-squad-story'](null, id), { error: 'This session is not in a squad.' }, String(id));
});
