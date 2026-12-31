// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad's wake and a session whose CLI still waits for the post-create command of its worktree (app/session-control-wiring.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { noAgents } = require('../testing/no-agents');
const { SessionControlWiring } = require(srcPaths.file('app/session-control-wiring'));
const { ScreenTools } = require(srcPaths.file('src/main/screen/screen-tools'));
const { createSquadDelivery, IDLE_DELAY_MS, ENTER_AFTER_MS } = require(srcPaths.file('squad-delivery'));
const { sessionStates } = require(srcPaths.file('session-states'));
const { withSetup, postCreatePrefix } = require(srcPaths.file('worktree-setup'));

const LINE = 'axiboard: message 0001 from lead. Run the read_messages tool.';

/** The app's wiring over one Claude session: what is typed into it, and the events it sends. `core`: the tools every session has. */
function wiringOf(id, core = { onLiveEvent() {} }) {
  const typed = [];
  const sinks = [];
  const session = { runtime: 'claude', exited: false, _cliBusy: false, pty: { write: (data) => typed.push(data) } };
  const nothing = () => {};
  const wiring = new SessionControlWiring({
    make: {
      createSquadStore: () => ({}),
      createSquadDelivery,
      createSessionControl: () => core,
      createControlTokens: () => ({}),
      createMcpHttpServer: () => ({}),
      createRpcHandler: () => nothing,
      createOpencodeTools: () => ({}),
    },
    db: { DATA_DIR: '/data', getMeta: () => null },
    log: {},
    app: { getVersion: () => '1.0.0' },
    getSetting: () => null,
    ipcMain: { handle: nothing },
    projects: { planTools: () => ({}) },
    ...noAgents(),
    launcher: {},
    addSink: (sink) => sinks.push(sink),
    activeSessions: new Map([[id, session]]),
    sessionStates,
  });
  const send = (isBusy) => {
    session._cliBusy = isBusy;
    for (const sink of sinks) sink('cli-busy-state', [id, isBusy]);
  };
  return { wiring, typed, send };
}

test("a wake is not typed while a session's CLI waits for its command, which would leave it unsent", async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { wiring, typed, send } = wiringOf('waiting');
  const setup = { command: 'true', mainPath: '/repo', worktreePath: '/repo.worktrees/x', branch: 'x' };
  await withSetup('waiting', setup, async () => postCreatePrefix('waiting', '/bin/sh', undefined, 'linux'));
  wiring.delivery.enqueue('waiting', LINE);
  t.mock.timers.tick(IDLE_DELAY_MS * 10);
  assert.deepEqual(typed, [], 'the command may still run');
  send(true); // the CLI is at work: the command has ended
  send(false);
  t.mock.timers.tick(IDLE_DELAY_MS);
  t.mock.timers.tick(ENTER_AFTER_MS);
  assert.deepEqual(typed, [LINE, '\r']);
});

test('a session with no command takes a wake as before', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { wiring, typed } = wiringOf('plain');
  wiring.delivery.enqueue('plain', LINE);
  t.mock.timers.tick(IDLE_DELAY_MS);
  assert.deepEqual(typed.slice(0, 1), [LINE]);
});

test('what the merge queue asks about sessions comes from the app, and its tools join once it serves them', async () => {
  const typed = [];
  const session = { runtime: 'claude', exited: false, projectPath: '/repo.worktrees/x', projectId: 'p', _cliBusy: false, pty: { write: (data) => typed.push(data) } };
  const rows = new Map();
  const posted = [];
  const nothing = () => {};
  const wiring = new SessionControlWiring({
    make: {
      createSquadStore: () => ({
        post: (message) => {
          posted.push(message);
          return { number: 1 };
        },
      }),
      createSquadDelivery,
      createSessionControl: () => ({ shared: { live: { currentId: (id) => id } }, onLiveEvent: nothing, tools: () => [], checkCaller: (id) => ({ ok: true, callerId: id }) }),
      createControlTokens: () => ({}),
      createMcpHttpServer: () => ({}),
      createRpcHandler: () => nothing,
      createOpencodeTools: () => ({}),
    },
    db: {
      DATA_DIR: '/data',
      getMeta: (id) => rows.get(id) ?? null,
      setSessionLaunch: (id, link) => rows.set(id, link),
      squadMembers: (squadId) => [...rows.values()].filter((row) => row.squadId === squadId),
    },
    log: {},
    app: { getVersion: () => '1.0.0' },
    getSetting: () => null,
    ipcMain: { handle: nothing },
    projects: { planTools: () => ({}) },
    ...noAgents(),
    launcher: {},
    addSink: nothing,
    activeSessions: new Map([['a', session]]),
    sessionStates,
  });
  const host = wiring.queueHost;
  assert.deepEqual(host.liveSession('a'), { folder: '/repo.worktrees/x', projectId: 'p' });
  assert.equal(host.liveSession('b'), null);
  host.setSessionLaunch('a', { squadId: 'sq', squadName: 'lead' });
  rows.set('a', { ...rows.get('a'), projectId: 'moved' });
  assert.equal(host.liveSession('a').projectId, 'moved', 'the row says where a session was moved to');
  assert.equal(host.getMeta('a').squadId, 'sq');
  assert.equal(host.squadMembers('sq').length, 1);
  assert.equal(host.post({ squadId: 'sq' }).number, 1);
  assert.equal(posted.length, 1);
  assert.equal(host.hasTools('b'), false);
  host.wake('a', LINE);
  const names = async () => (await wiring.control.toolsFor({ callerId: 'a' })).map(({ name }) => name);
  // The core of this test has none: these are the ones every session has beside it (agents/).
  const own = await names();
  assert.deepEqual(own.toSorted(), ['read_guide', 'update_agent', 'wait_until']);
  wiring.serveQueue({ isFor: async () => true, call: async () => ({ ok: true, value: 'queued' }) });
  assert.equal((await names()).length, own.length + 6);
  assert.deepEqual(await wiring.control.call('a', 'land', {}), { ok: true, value: 'queued' });
});

test('a session is told of the tools of the screen, and sees with them, once the app serves them', async () => {
  const core = { shared: { live: { currentId: (id) => id } }, onLiveEvent() {}, tools: () => [{ name: 'core' }], checkCaller: (id) => ({ ok: true, callerId: id }), call: async () => ({ ok: false, error: 'No such tool.' }) };
  const { wiring } = wiringOf('a', core);
  const names = async (callerId) => (await wiring.control.toolsFor({ callerId })).map(({ name }) => name);
  const own = ['read_guide', 'update_agent', 'wait_until']; // what every session has beside the core (agents/)
  assert.deepEqual((await names('a')).toSorted(), ['core', ...own]);
  assert.deepEqual(await wiring.control.call('a', 'look_at_screen', {}), { ok: false, error: 'No such tool.' });
  wiring.serveScreen(
    new ScreenTools({
      looks: { look: async (looker) => `seen by ${looker.id}` },
      lookers: { mayLook: (id) => id === 'a', during: (id, look) => look({ id }) },
      isOn: () => true,
      sees: 'windows',
      log: {},
    }),
  );
  assert.deepEqual((await names('a')).toSorted(), ['annotate_screen', 'core', 'look_at_screen', ...own]);
  assert.deepEqual((await names('b')).toSorted(), ['core', ...own]);
  assert.deepEqual(await wiring.control.call('a', 'look_at_screen', {}), { ok: true, value: 'seen by a' });
});

test('what a fixer needs comes from the app: the running agents, the folder settings, the CLI of a session', async () => {
  const sessions = new Map([
    ['a', { runtime: 'claude', exited: false, projectPath: '/repo.worktrees/x', type: 'cli', pty: {} }],
    ['gone', { runtime: 'claude', exited: true, projectPath: '/repo', type: 'cli', pty: {} }],
    ['shell', { exited: false, projectPath: '/repo', type: 'terminal', isPlainTerminal: true, pty: {} }],
  ]);
  const nothing = () => {};
  const made = [];
  const launcher = { launch: async () => ({}) };
  const notify = () => ({ id: 1 });
  const wiring = new SessionControlWiring({
    make: {
      createSquadStore: () => ({}),
      createSquadDelivery,
      createSessionControl: () => ({ onLiveEvent: nothing }),
      createControlTokens: () => ({}),
      createMcpHttpServer: () => ({}),
      createRpcHandler: () => nothing,
      createOpencodeTools: () => ({}),
    },
    db: { DATA_DIR: '/data', getSetting: () => null, getCachedSessionInfo: (id) => (id === 'a' ? { runtime: 'codex' } : null) },
    log: { info: nothing, warn: nothing },
    app: { getVersion: () => '1.0.0' },
    getSetting: () => null,
    setSetting: nothing,
    ipcMain: { handle: nothing },
    projects: { planTools: () => ({}) },
    ...noAgents(),
    launcher,
    addSink: nothing,
    activeSessions: sessions,
    sessionStates,
    settingsFor: (folder) => ({ folder }),
    isCliEnabled: (cli) => cli === 'codex',
    notify,
    sessionsReady: async () => 'ready',
    createWorktree: async (projectId, spec) => {
      made.push([projectId, spec.repoPath]);
      return { error: 'no' };
    },
    claudeConfigFiles: () => ['/config.json'],
    copyIncludesDecision: async () => ({ keys: [] }),
  });
  const host = wiring.fixerHost;
  assert.equal(await host.ready(), 'ready');
  assert.deepEqual(host.running(), [{ sessionId: 'a', folder: '/repo.worktrees/x' }]);
  assert.equal(host.settingsFor('/repo').folder, '/repo');
  assert.deepEqual([host.isCliEnabled('codex'), host.runtimeOf('a'), host.runtimeOf('b')], [true, 'codex', null]);
  assert.equal(host.launcher, launcher);
  assert.equal(host.notify, notify);
  assert.deepEqual(await host.createWorktree('p', { repoPath: '/repo' }), { error: 'no' });
  assert.deepEqual(made, [['p', '/repo']]);
  assert.equal(await host.carryAnswers('/repo', '/repo.worktrees/x'), undefined);
});
