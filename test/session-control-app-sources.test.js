// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tools that look at Axiboard itself are given of the app
// (app/session-control-wiring.ts, sources): the same handlers, marks and lists
// that its windows show.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { SessionControlWiring } = require(paths.file('src/main/app/session-control-wiring'));

/** The sources, over an app that has what `world` says. `asked` is what the app's handlers were asked. */
function sourcesOver(world) {
  const asked = [];
  const nothing = () => {};
  const wiring = new SessionControlWiring({
    make: {
      createSessionControl: deps => ({ deps, onLiveEvent: nothing }), createControlTokens: nothing, createSquadStore: nothing,
      createSquadDelivery: () => ({}), createMcpHttpServer: nothing, createRpcHandler: nothing, createOpencodeTools: () => ({}),
    },
    app: { getVersion: () => '1.2.3' }, log: {}, db: { DATA_DIR: '/data', database: world.database }, addSink: nothing, getSetting: () => null, setSetting: nothing,
    projects: {
      planTools: () => ({}), listSchedules: () => world.schedules,
      schedulePausedReason: ({ enabled }) => (enabled ? null : 'off'),
    },
    ask: (channel, ...args) => { asked.push([channel, ...args]); return world.answers[channel]; },
    taskManager: { listProcesses: () => world.tasks },
    places: { inFront: async win => world.inFront.get(win) }, mainWindow: () => world.mainWindow,
    notices: () => ({ ready: world.ready, read: [] }), alerts: () => world.alerts,
  });
  return { app: wiring.control.deps.app, stopSession: wiring.control.deps.stopSession, asked };
}

test('the marks, the alerts, the tasks and the schedules are those of the app at that moment', async () => {
  const mainWindow = {};
  const world = {
    ready: ['s1'], alerts: [{ kind: 'attention', sessionId: 's2' }], tasks: [{ projectPath: '/work/app', label: 'dev' }],
    schedules: [{ id: 'a', enabled: true }, { id: 'b', enabled: false }],
    mainWindow, inFront: new Map([[mainWindow, { view: 'settings' }]]),
  };
  const { app } = sourcesOver(world);
  assert.deepEqual([app.unread(), app.alerts(), app.runningTasks()], [['s1'], world.alerts, world.tasks]);
  assert.deepEqual(app.schedules(), [{ id: 'a', enabled: true, paused: null }, { id: 'b', enabled: false, paused: 'off' }]);
  assert.deepEqual(await app.place(), { view: 'settings' });
  assert.ok(Math.abs(app.now() - Date.now()) < 5000);
  world.ready = [];
  assert.deepEqual(app.unread(), []);
});

test("the notifications are the app's unread ones, and the Stop button's handler stops a session", async () => {
  const { app, stopSession, asked } = sourcesOver({ answers: { 'get-notifications': { items: [{ id: 1 }], more: false }, 'stop-session': { ok: true } } });
  assert.deepEqual(app.notifications(), [{ id: 1 }]);
  assert.deepEqual(await stopSession('s1'), { ok: true });
  app.ask('get-usage', 'work');
  assert.deepEqual(asked, [['get-notifications', 'unread'], ['stop-session', 's1'], ['get-usage', 'work']]);
});

test("words are looked for in the app's own index", () => {
  const database = memoryDatabase();
  database.exec("CREATE VIRTUAL TABLE search_fts USING fts5(title, body, tokenize='trigram case_sensitive 0')");
  database.exec('CREATE TABLE search_map (rowid INTEGER PRIMARY KEY, id TEXT NOT NULL, type TEXT NOT NULL, folder TEXT)');
  database.exec("INSERT INTO search_map(rowid, id, type) VALUES (1, 's1', 'session')");
  database.exec("INSERT INTO search_fts(rowid, title, body) VALUES (1, 'Fix the parser', '')");
  const { app } = sourcesOver({ database });
  assert.deepEqual(app.findText({ query: 'parser', limit: 5 }).map(({ id }) => id), ['s1']);
  assert.deepEqual(app.findText({ query: 'lexer', limit: 5 }), []);
});
