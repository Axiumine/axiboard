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

/** The sources, over an app that has what `world` says. `asked` is what the app's handlers were asked, `hear` what it says to all. */
function sourcesOver(world, more = {}) {
  const asked = [];
  const sinks = [];
  const nothing = () => {};
  const wiring = new SessionControlWiring({
    make: {
      createSessionControl: (deps) => ({ deps, onLiveEvent: nothing }),
      createControlTokens: nothing,
      createSquadStore: nothing,
      createSquadDelivery: () => ({ rekey: nothing, onStateChange: nothing }),
      createMcpHttpServer: nothing,
      createRpcHandler: nothing,
      createOpencodeTools: () => ({ rekey: nothing }),
    },
    app: { getVersion: () => '1.2.3' },
    log: {},
    db: { DATA_DIR: '/data', database: world.database },
    addSink: (sink) => sinks.push(sink),
    activeSessions: new Map(),
    getSetting: () => null,
    setSetting: nothing,
    projects: {
      planTools: () => ({}),
      listSchedules: () => world.schedules,
      schedulePausedReason: ({ enabled }) => (enabled ? null : 'off'),
    },
    ask: (channel, ...args) => {
      asked.push([channel, ...args]);
      return world.answers[channel];
    },
    taskManager: { listProcesses: () => world.tasks },
    places: { inFront: async (win) => world.inFront.get(win) },
    mainWindow: () => world.mainWindow,
    notices: () => ({ ready: world.ready, read: [] }),
    alerts: () => world.alerts,
    ipcMain: { handle: nothing },
    emit: nothing,
    ...more,
  });
  const hear = (channel, ...args) => {
    for (const sink of sinks) sink(channel, args);
  };
  return { app: wiring.control.deps.app, stopSession: wiring.control.deps.stopSession, asked, hear };
}

test('the marks, the alerts, the tasks and the schedules are those of the app at that moment', async () => {
  const mainWindow = {};
  const world = {
    ready: ['s1'],
    alerts: [{ kind: 'attention', sessionId: 's2' }],
    tasks: [{ projectPath: '/work/app', label: 'dev' }],
    schedules: [
      { id: 'a', enabled: true },
      { id: 'b', enabled: false },
    ],
    mainWindow,
    inFront: new Map([[mainWindow, { view: 'settings' }]]),
  };
  const { app } = sourcesOver(world);
  assert.deepEqual([app.unread(), app.alerts(), app.runningTasks()], [['s1'], world.alerts, world.tasks]);
  assert.deepEqual(app.schedules(), [
    { id: 'a', enabled: true, paused: null },
    { id: 'b', enabled: false, paused: 'off' },
  ]);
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
  assert.deepEqual(asked, [
    ['get-notifications', 'unread'],
    ['stop-session', 's1'],
    ['get-usage', 'work'],
  ]);
});

test("words are looked for in the app's own index", () => {
  const database = memoryDatabase();
  database.exec("CREATE VIRTUAL TABLE search_fts USING fts5(title, body, tokenize='trigram case_sensitive 0')");
  database.exec('CREATE TABLE search_map (rowid INTEGER PRIMARY KEY, id TEXT NOT NULL, type TEXT NOT NULL, folder TEXT)');
  database.exec("INSERT INTO search_map(rowid, id, type) VALUES (1, 's1', 'session')");
  database.exec("INSERT INTO search_fts(rowid, title, body) VALUES (1, 'Fix the parser', '')");
  const { app } = sourcesOver({ database });
  assert.deepEqual(
    app.findText({ query: 'parser', limit: 5 }).map(({ id }) => id),
    ['s1'],
  );
  assert.deepEqual(app.findText({ query: 'lexer', limit: 5 }), []);
});

test('the log of changes is made when first asked for, and follows a session that changes its id', () => {
  const { app, hear } = sourcesOver({ database: memoryDatabase() });
  hear('session-detected', 'none', 'none'); // nothing to move, and nothing made for it
  hear('cli-busy-state', 'temporary', true);
  const change = { sessionId: 'temporary', projectId: null, tool: 't', op: 'o', targetType: 'session', targetId: 'temporary', targetProjectId: null, before: {}, after: {} };
  const id = app.changes().record(change);
  assert.equal(app.changes(), app.changes());
  hear('session-detected', 'temporary', 'real');
  assert.deepEqual([app.changes().get(id).sessionId, app.changes().get(id).targetId], ['real', 'real']);
  // A branch: the old conversation keeps its name and its star, so what was done to it stays with it.
  hear('session-forked', 'real', 'branch');
  assert.deepEqual([app.changes().get(id).sessionId, app.changes().get(id).targetId], ['branch', 'real']);
  hear('session-forked', 'branch', 'real');
  hear('session-detected', 'real', null);
  assert.equal(app.changes().get(id).sessionId, 'real');
});

test('the windows are those of the app, and a change of the log is told to them', async () => {
  const handled = {};
  const heard = [];
  const database = memoryDatabase();
  const { app } = sourcesOver(
    { database },
    {
      ipcMain: {
        handle: (channel, run) => {
          handled[channel] = run;
        },
      },
      emit: (...args) => {
        heard.push(args);
      },
      isLooking: (id) => id === 's1',
      inOwnWindow: (id) => id === 's2',
      hasPendingDiff: (id) => id === 's3',
      db: {
        DATA_DIR: '/data',
        database,
        listProjects: () => [{ id: 'p', name: 'App' }],
        listTracks: () => [{ id: 't', name: 'Parser' }],
        getMeta: (id) => (id === 'named' ? { name: 'Mine' } : null),
        getCachedSessionInfo: (id) => ({ titled: { aiTitle: 'A title' }, summed: { summary: 'A summary' } })[id] ?? null,
      },
    },
  );
  const { screen } = app;
  assert.deepEqual([screen.isLooking('s1'), screen.inOwnWindow('s2'), screen.hasPendingDiff('s3')], [true, true, true]);
  screen.send('open-in-app', { kind: 'session' });
  assert.deepEqual(heard, [['open-in-app', { kind: 'session' }]]);

  const change = { sessionId: 's1', projectId: null, tool: 'update_sessions', op: 'move', targetType: 'session', before: { projectId: null }, after: { projectId: 'p', trackId: 't' } };
  for (const targetId of ['named', 'titled', 'summed', 'bare']) app.changes().record({ ...change, targetId, targetProjectId: 'p' });
  assert.deepEqual(heard.at(-1), ['session-changes-changed', ['s1']]);
  assert.deepEqual(handled['get-changed-sessions']({}), ['s1']);
  const rows = handled['get-session-changes']({}, 's1');
  // One with no name and no title yet is not named by its id.
  assert.deepEqual(
    rows.map((row) => row.what),
    ['Moved a session', ...['A summary', 'A title', 'Mine'].map((title) => `Moved the session “${title}”`)],
  );
  assert.deepEqual(rows[0].after, ['Project: App', 'Track: Parser']);
  // Until the core offers its undo, there is none.
  assert.deepEqual(await handled['undo-session-change']({}, 's1', 1), { ok: false, error: 'Axiboard cannot undo changes now.' });
  app.offerUndo(async (sessionId, id) => ({ ok: true, asked: [sessionId, id] }));
  assert.deepEqual(await handled['undo-session-change']({}, 's1', 2), { ok: true, asked: ['s1', 2] });
});

test('the place of a star is put back in the database, and the windows are told', () => {
  const database = memoryDatabase();
  database.exec('CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, starred INTEGER, starTint INTEGER, pinRank INTEGER)');
  database.exec("INSERT INTO session_meta VALUES ('s1', 1, 7, NULL), ('s2', 0, NULL, NULL)");
  const heard = [];
  const { app } = sourcesOver(
    { database },
    {
      emit: (...args) => {
        heard.push(args);
      },
    },
  );
  app.restoreStar('s1', { starTint: 3, pinRank: 2 });
  app.restoreStar('s2', { starTint: 3, pinRank: 2 });
  assert.deepEqual(
    database
      .prepare('SELECT starTint, pinRank FROM session_meta ORDER BY sessionId')
      .all()
      .map((row) => [row.starTint, row.pinRank]),
    [
      [3, 2],
      [null, null],
    ],
  );
  assert.deepEqual(heard, [['projects-changed'], ['projects-changed']]);
});

test("the tasks of a folder, the end of a stuck one, the questions and the marks of prompts are the app's", async (t) => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-sources-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  fs.mkdirSync(path.join(folder, '.vscode'));
  fs.writeFileSync(path.join(folder, '.vscode', 'tasks.json'), JSON.stringify({ version: '2.0.0', tasks: [{ label: 'dev', type: 'shell', command: 'npm run dev' }] }));
  const database = memoryDatabase();
  const { app } = sourcesOver({ database }, { projects: { planTools: () => ({}), worktreeParentFor: () => null } });
  assert.deepEqual(
    app.tasksIn(folder).map((task) => task.label),
    ['dev'],
  );

  const child = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the rule takes the event's name for a program's: none is started here
  const gone = new Promise((resolve) => child.on('exit', (code, signal) => resolve(signal)));
  app.killTask(child.pid);
  assert.equal(await gone, 'SIGKILL');

  assert.deepEqual(app.confirmations().list(), []);
  app.markAgentPrompt('s', 'Do it.');
  const { createAgentPrompts } = require(paths.file('src/main/schedules/agent-prompts'));
  assert.equal(createAgentPrompts(database).isAgentWritten('s', 'Do it.'), true);
});

test('a running session is called by the title its CLI shows, until its transcript gives a name', () => {
  const { app } = sourcesOver({}, { activeSessions: new Map([['s1', { _cliTitle: 'Fix the cart' }]]) });
  assert.deepEqual([app.cliTitleOf('s1'), app.cliTitleOf('gone')], ['Fix the cart', undefined]);
});
