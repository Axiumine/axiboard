// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which settings a session gets when the one that starts it runs in a worktree
// that start_session made: those of the folder that worktree came from, not the
// global ones, which may allow more. The core, the squads and the tokens are
// the real ones, wired as main.ts does (app/session-control-wiring.ts); the
// database, the launcher and the servers are fakes.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SessionControlWiring } = require(srcPaths.file('src/main/app/session-control-wiring'));
const { createSessionControl } = require(srcPaths.file('session-control'));
const { createControlTokens } = require(srcPaths.file('session-control-tokens'));
const { createSquadDelivery } = require(srcPaths.file('squad-delivery'));
const { createSquadStore } = require(srcPaths.file('squad-store'));

const REPO = '/Users/demo/app';
const TREE = '/Users/demo/app.worktrees/feat-parser';
const DEFAULTS = { agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 5, agentSessionsMaxRunning: 10 };
const TOOLS_OFF = "Axiboard's tools are turned off for this folder.";

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-worktree-settings-'));
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

/** What stays when the app closes: the settings, the sessions' rows and the project's folders. */
function createStore({ global = {}, repo = {} } = {}) {
  return {
    settings: new Map([
      ['global', global],
      [`project:${REPO}`, repo],
    ]),
    rows: new Map([['lead', {}]]),
    folders: [],
    live: new Map([['lead', REPO]]), // a running session and its folder
  };
}

/** The app, over `store`. `launches` has the options each session was started with. */
function startApp(store, ready) {
  const launches = [];
  const given = {};
  const nothing = () => {};
  const settingsFor = (folder) => ({ ...DEFAULTS, ...store.settings.get('global'), ...store.settings.get(`project:${folder}`) });
  const project = { id: 'p1', name: 'App', root: REPO };
  const wiring = new SessionControlWiring({
    make: {
      createSessionControl,
      createControlTokens,
      createSquadStore,
      createSquadDelivery,
      createMcpHttpServer: () => ({ start: async () => 1, stop: async () => {}, url: () => 'http://127.0.0.1:1/mcp' }),
      createRpcHandler: () => nothing,
      createOpencodeTools: (options) => {
        Object.assign(given, options);
        return { rekey: nothing, state: () => null, hasTools: () => false };
      },
    },
    app: { getVersion: () => '1.2.3' },
    ipcMain: { handle: nothing },
    log: { info: nothing, warn: nothing, error: (...args) => assert.fail(args.join(' ')) },
    db: {
      DATA_DIR: dataDir,
      getMeta: (id) => store.rows.get(id) ?? null,
      getCachedSessionInfo: () => null,
      setSessionLaunch: (id, link) => {
        store.rows.set(id, { ...store.rows.get(id), ...link });
      },
      countLaunchedBy: (id) => [...store.rows.values()].filter((row) => row.launchedBy === id).length,
      squadMembers: (squadId) => [...store.rows].filter(([, row]) => row.squadId === squadId).map(([sessionId, row]) => ({ sessionId, squadName: row.squadName })),
      listProjects: () => [project],
      listProjectFolders: () => store.folders,
      listTracks: () => [],
    },
    projects: {
      isInside: (folder, parent) => folder === parent || folder.startsWith(`${parent}/`),
      resolveScheduleContext: () => ({ target: { projectPath: REPO } }),
      planTools: () => ({}),
    },
    activeSessions: new Map(),
    sessionStates: () => [...store.live].map(([sessionId, projectPath]) => ({ sessionId, type: 'cli', runtime: 'claude', projectPath, projectId: 'p1', exited: false })),
    launcher: {
      async launch({ projectPath, projectId, options }, { launch }) {
        const sessionId = `s${store.rows.size}`;
        launches.push({ folder: projectPath, permissionMode: options.permissionMode });
        store.live.set(sessionId, projectPath);
        store.rows.set(sessionId, { projectId, ...launch });
        return { sessionId };
      },
    },
    ...require('../testing/no-agents').noAgents(ready),
    emit: nothing,
    addSink: nothing,
    getHarness: nothing,
    getSetting: (key) => store.settings.get(key) ?? null,
    setSetting: (key, value) => {
      store.settings.set(key, value);
    },
    settingsFor,
    isCliEnabled: () => true,
    createWorktree: async (_projectId, { branch }) => {
      if (branch === 'refused') return { error: 'refused already exists' };
      const tree = `${REPO}.worktrees/${branch.replace('/', '-')}`;
      store.folders.push({ path: tree, mode: 'worktree' });
      return { ok: true, worktree: { path: tree } };
    },
    claudeConfigFiles: () => [],
    buildProjectsFromCache: () => [],
  });
  return {
    launches,
    store,
    given,
    /** Start a session that must start; its id. */
    async start(caller, args = {}) {
      const result = await wiring.control.call(caller, 'start_session', { prompt: 'Do the work', ...args });
      assert.equal(result.ok, true, result.error);
      return result.value.sessionId;
    },
    /** A start that must be refused; its error. */
    async refused(caller, args) {
      const result = await wiring.control.call(caller, 'start_session', { prompt: 'Do the work', ...args });
      assert.equal(result.ok, false);
      return result.error;
    },
    mayCall: (id) => wiring.control.checkCaller(id),
  };
}

const STRICT = { global: { permissionMode: 'bypassPermissions' }, repo: { permissionMode: 'plan' } };

test('a session in a worktree starts others with the settings of the folder the worktree came from', async () => {
  const app = startApp(createStore(STRICT));
  const child = await app.start('lead', { worktree: 'feat/parser' });
  await app.start(child);
  assert.deepEqual(app.launches, [
    { folder: TREE, permissionMode: 'plan' },
    { folder: TREE, permissionMode: 'plan' },
  ]);
});

test('the same after a restart of the app', async () => {
  const store = createStore(STRICT);
  const child = await startApp(store).start('lead', { worktree: 'feat/parser' });
  store.settings = new Map([...store.settings].map(([key, value]) => [key, JSON.parse(JSON.stringify(value))])); // as the database gives them back
  const again = startApp(store);
  await again.start(child);
  assert.deepEqual(again.launches, [{ folder: TREE, permissionMode: 'plan' }]);
});

test('a worktree made from a worktree keeps to the first folder', async () => {
  const app = startApp(createStore(STRICT));
  const child = await app.start('lead', { worktree: 'feat/parser' });
  const grandchild = await app.start(child, { worktree: 'feat/lexer' });
  await app.start(grandchild);
  assert.deepEqual(
    app.launches.map((launch) => launch.permissionMode),
    ['plan', 'plan', 'plan'],
  );
});

test('what the user sets for the worktree itself comes first, one setting at a time', async () => {
  const app = startApp(createStore({ ...STRICT, repo: { permissionMode: 'plan', chrome: true } }));
  const child = await app.start('lead', { worktree: 'feat/parser' });
  app.store.settings.set(`project:${TREE}`, {});
  await app.start(child);
  app.store.settings.set(`project:${TREE}`, { permissionMode: 'acceptEdits' });
  await app.start(child);
  assert.deepEqual(
    app.launches.slice(1).map((launch) => launch.permissionMode),
    ['plan', 'acceptEdits'],
  );
});

test("in a worktree the user made, the settings are the ones the user's own sessions get there", async () => {
  const store = createStore(STRICT);
  store.folders.push({ path: TREE, mode: 'worktree' });
  store.live.set('own', TREE);
  store.rows.set('own', {});
  const app = startApp(store);
  await app.start('own');
  assert.deepEqual(app.launches, [{ folder: TREE, permissionMode: 'bypassPermissions' }]);
});

test("the tools' switch of the first folder holds in its worktrees too", async () => {
  const app = startApp(createStore({ global: { agentSessions: false }, repo: { agentSessions: true } }));
  const child = await app.start('lead', { worktree: 'feat/parser' });
  assert.deepEqual(app.mayCall(child), { ok: true, callerId: child }, 'on there, and off everywhere else');
  app.store.settings.set(`project:${REPO}`, { agentSessions: false });
  assert.deepEqual(app.mayCall(child), { ok: false, error: TOOLS_OFF });
});

test('two worktrees that replaced each other do not go round in a circle', async () => {
  const store = createStore(STRICT);
  store.settings.set('agentSessions:worktrees', [
    [TREE, `${REPO}.worktrees/old`],
    [`${REPO}.worktrees/old`, TREE],
  ]);
  store.live.set('own', TREE);
  store.rows.set('own', {});
  const app = startApp(store);
  await app.start('own');
  assert.equal(app.launches[0].permissionMode, 'bypassPermissions');
});

test('only the last 500 are remembered, and not one that could not be made', async () => {
  const store = createStore(STRICT);
  store.settings.set(
    'agentSessions:worktrees',
    Array.from({ length: 500 }, (_, i) => [`/trees/${i}`, REPO]),
  );
  const app = startApp(store);
  await app.start('lead', { worktree: 'feat/parser' });
  const kept = store.settings.get('agentSessions:worktrees');
  assert.deepEqual([kept.length, kept[0], kept.at(-1)], [500, ['/trees/1', REPO], [TREE, REPO]]);
  assert.equal(await app.refused('lead', { worktree: 'refused' }), 'refused already exists');
  assert.deepEqual(store.settings.get('agentSessions:worktrees'), kept);
});

test('the text the app wrote for an OpenCode session is looked for in its row, and one without a row has none', () => {
  const app = startApp(createStore());
  assert.equal(app.given.texts.has('lead'), false);
  assert.equal(app.given.texts.has('gone'), false);
  app.store.rows.set('lead', { opencodeText: 'written' });
  assert.equal(app.given.texts.has('lead'), true);
});

test('an OpenCode session is told of the agents too, as the others are', async () => {
  assert.equal(await startApp(createStore()).given.moreInstructions('lead'), '', 'nothing when there is none');
  const ready = { areas: [{ id: 'design', name: 'Design' }], agents: [{ id: 'ui-designer', name: 'UI designer', role: 'draws screens', area: 'design', icon: 'globe', color: 'blue', skills: [] }] };
  assert.match(await startApp(createStore(), ready).given.moreInstructions('lead'), /^- The user has agents in Axiboard, and squads of them\./);
});
