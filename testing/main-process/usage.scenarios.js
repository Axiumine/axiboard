// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's view of the running sessions: who owns a process, what the Task
// Manager measures, the accounts a session runs under, and the transcripts it
// reads. Run by test/main-process-usage.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */
/** @typedef {{ kind: string, id?: string, projectPath?: string | null, pid?: number | null, type?: string, runtime?: string | null, startedAt?: number, busy?: boolean, stopRequested?: boolean }} MeasuredOwner */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** @type {{ rows: Map<string, object>, harness: null }} */
const state = { rows: new Map(), harness: null };
const fakeHarness = { id: 'fake', readEntriesSince: (/** @type {{ sessionId: string }} */ row, /** @type {number} */ offset) => ({ entries: [{ from: row.sessionId, offset }] }) };
const stubs = {
  'db.getCachedSessionInfo': (/** @type {string} */ id) => state.rows.get(id) ?? h.real('db').getCachedSessionInfo(id),
  'harnesses/index.getHarness': (/** @type {string} */ runtime) => (runtime === 'fake' ? fakeHarness : h.real('harnesses/index').getHarness(runtime)),
};
const fresh = (/** @type {Record<string, unknown>} */ extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), stubs: { ...stubs, ...extra } });
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const tmpDir = (/** @type {string} */ name) => h.tmp(name);

test('a live session is found by its id or by the real id a fork gave it, until it exits', async () => {
  const ctx = await fresh();
  const { ownedSession } = ctx.first('register', 'ipc/task-manager').args[1]();
  const sessions = sessionsOf(ctx);
  const live = { exited: false, realSessionId: 'real-1', pty: { pid: 4001 } };
  sessions.set('temp-1', live);
  assert.equal(ownedSession('temp-1'), live);
  assert.equal(ownedSession('real-1'), live);
  assert.equal(ownedSession('missing'), null);
  live.exited = true;
  assert.equal(ownedSession('temp-1'), null);
  assert.equal(ownedSession('real-1'), null);
  sessions.clear();
});

test('the transcripts of a Claude project folder are listed by file, none for a missing folder', async () => {
  const ctx = await fresh();
  const { transcriptsIn } = ctx.first('createAccountWatch').args[0]();
  const folder = '-tmp-usage-project';
  const dir = path.join(os.homedir(), '.claude', 'projects', folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'a.jsonl'), '');
  fs.writeFileSync(path.join(dir, 'b.txt'), '');
  assert.deepEqual([...transcriptsIn(folder)], ['a.jsonl']);
  assert.deepEqual([...transcriptsIn('-tmp-missing')], []);
});

test('a Claude account added or forgotten refreshes the lists, the hooks, the watcher and the windows', async () => {
  const ctx = await fresh();
  const { accountsChanged } = ctx.first('register', 'ipc/claude-accounts').args[1]();
  const events = ctx.fakes.remote.events;
  events.length = 0;
  accountsChanged();
  assert.deepEqual(
    events.filter(([channel]) => channel === 'claude-accounts-changed'),
    [['claude-accounts-changed', null]],
  );
  assert.ok(ctx.windows.some((w) => w.webContents.sent.some(([channel]) => channel === 'projects-changed')));
  const failing = await fresh({
    'session-cache.reconcileCacheFromFilesystem': () => {
      throw new Error('no disk');
    },
  });
  failing.first('register', 'ipc/claude-accounts').args[1]().accountsChanged();
  assert.equal(h.need(failing.logCalls.find(([, tag]) => tag === '[claude-account]'))[2], 'no disk');
});

test('the accounts handler reaches the live sessions, the folders and the indexed folders', async () => {
  const ctx = await fresh();
  const deps = ctx.first('register', 'ipc/claude-accounts').args[1]();
  const sessions = sessionsOf(ctx);
  const live = { exited: false, pty: { pid: 1 } };
  sessions.set('l1', live);
  sessions.set('l2', { exited: true, pty: { pid: 2 } });
  assert.deepEqual(deps.liveSessions(), [live]);
  assert.equal(deps.liveSession('l1'), live);
  assert.equal(deps.frontSessionId, null);
  assert.equal(deps.homedir, os.homedir());
  assert.equal(typeof h.record(deps.indexedFolders()).next, 'function');
  deps.removeIndexedFolder('-tmp-not-indexed');
  assert.equal(deps.listProjects, db().listProjects);
  sessions.clear();
});

test('the Task Manager lists a process owner for each live session and each running task', async () => {
  const ctx = await fresh();
  const monitor = ctx.first('createProcessMonitor').result;
  /** @type {{ owners: MeasuredOwner[], options: { hostNames: string[] } }[]} */
  const seen = [];
  Object.assign(monitor, {
    usage: async (/** @type {MeasuredOwner[]} */ owners, /** @type {{ hostNames: string[] }} */ options) => {
      seen.push({ owners, options });
      return { measure: 'rss', app: { pid: 1 }, total: { bytes: 5 }, owners: [{ id: 'o' }] };
    },
    systemMemory: async () => ({ totalBytes: 100, usedBytes: 40 }),
    disks: async () => [{ name: 'root', mount: '/', totalBytes: 10, freeBytes: 5, primary: true }],
  });
  const tasks = ctx.first('createTaskManager').result;
  Object.assign(tasks, { listProcesses: () => [{ projectPath: '/p', label: 'dev', pid: 77, startedAt: 5, stopRequested: false }] });
  const sessions = sessionsOf(ctx);
  const cli = { exited: false, realSessionId: 'real-a', runtime: 'codex', projectPath: '/p', _openedAt: 11, _cliBusy: true, stopRequested: true, pty: { pid: 301 } };
  sessions.set('temp-a', cli);
  sessions.set('real-a', cli);
  sessions.set('term', { exited: false, isPlainTerminal: true, pty: {} });
  sessions.set('done', { exited: true, pty: { pid: 303 } });
  sessions.set('cli-b', { exited: false, pty: { pid: 304 } });
  const { measureProcessUsage } = ctx.first('register', 'ipc/process-usage').args[1]();
  const answer = h.record(await measureProcessUsage());
  const { owners, options } = h.need(seen[0]);
  assert.deepEqual(options.hostNames, ['herdr-core', 'herdr-core.exe']);
  assert.deepEqual(
    owners.map((owner) => [owner.kind, owner.id, owner.pid, owner.type, owner.runtime]),
    [
      ['session', 'real-a', 301, 'cli', 'codex'],
      ['session', 'term', null, 'terminal', null],
      ['session', 'cli-b', 304, 'cli', null],
      ['task', '/p\0dev', 77, 'task', undefined],
    ],
  );
  assert.deepEqual([owners[0].startedAt, owners[0].busy, owners[0].stopRequested, owners[1].busy, owners[1].projectPath], [11, true, true, false, null]);
  assert.deepEqual([answer.platform, answer.totalMemBytes, answer.usedMemBytes, answer.memoryMeasure, answer.axiboard, answer.owners], [process.platform, 100, 40, 'rss', { bytes: 5 }, [{ id: 'o' }]]);
  assert.equal(h.record(h.list(answer.disks)[0]).mount, '/');
  assert.equal(typeof answer.sampledAt, 'number');
  sessions.clear();
});

test('the root process of an owner is the live session pid or the running task pid', async () => {
  const ctx = await fresh();
  /** @type {{ ownerRootPid(owner: { kind: string, id?: string, projectPath?: string | null, label?: string | null } | null): number | null | undefined }} */
  const { ownerRootPid } = ctx.first('register', 'ipc/task-manager').args[1]();
  sessionsOf(ctx).set('s1', { exited: false, pty: { pid: 555 } });
  sessionsOf(ctx).set('s2', { exited: false, pty: {} });
  Object.assign(ctx.first('createTaskManager').result, {
    listProcesses: () => [
      { projectPath: '/p', label: 'a', pid: 1 },
      { projectPath: '/p', label: 'b', pid: 2 },
      { projectPath: '/q', label: 'b', pid: 3 },
    ],
  });
  assert.equal(ownerRootPid({ kind: 'session', id: 's1' }), 555);
  assert.equal(ownerRootPid({ kind: 'session', id: 's2' }), null);
  assert.equal(ownerRootPid({ kind: 'session', id: 'none' }), null);
  assert.equal(ownerRootPid({ kind: 'task', projectPath: '/p', label: 'b' }), 2);
  assert.equal(ownerRootPid({ kind: 'task', projectPath: '/none', label: 'b' }), null);
  assert.equal(ownerRootPid({ kind: 'other' }), null);
  assert.equal(ownerRootPid(null), null);
  sessionsOf(ctx).clear();
});

test('the disks are measured at most every fifteen seconds, and a failure is an empty list', async () => {
  const ctx = await fresh();
  const monitor = ctx.first('createProcessMonitor').result;
  /** @type {unknown[]} */
  const asked = [];
  const disksAre = (/** @type {(query: unknown) => Promise<unknown>} */ disks) => Object.assign(monitor, { disks });
  disksAre(async (query) => {
    asked.push(query);
    return [{ mount: '/a' }, { mount: '/b' }];
  });
  Object.assign(monitor, { usage: async () => ({ owners: [] }), systemMemory: async () => ({ totalBytes: 1, usedBytes: 1 }) });
  db().setSetting('global', { projectsRoot: '/work' });
  const { diskUsage, measureProcessUsage } = ctx.first('register', 'ipc/process-usage').args[1]();
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    await measureProcessUsage();
    now += 14_000;
    await measureProcessUsage();
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0], { paths: ['/work', ctx.electron.app.getAppPath()] });
    now += 2_000;
    disksAre(async () => {
      throw new Error('no df');
    });
    assert.deepEqual(h.record(await measureProcessUsage()).disks, []);
    db().setSetting('global', {});
    now += 20_000;
    disksAre(async (query) => {
      asked.push(query);
      return [];
    });
    await measureProcessUsage();
    assert.deepEqual(asked.at(-1), { paths: [ctx.electron.app.getAppPath()] });
    const listed = h.having(ctx.first('createDiskUsage').args[0], 'listMounts');
    disksAre(async () => [{ mount: '/a' }, { mount: '/b' }]);
    now += 20_000;
    assert.deepEqual(await listed.listMounts(), ['/a', '/b']);
    assert.deepEqual(
      listed.listProjects(),
      db()
        .listProjects()
        .map((p) => ({
          id: p.id,
          name: p.name,
          root: p.root,
          status: p.status,
          folders: db()
            .listProjectFolders(p.id)
            .map((f) => f.path),
        })),
    );
    assert.equal(diskUsage, ctx.first('createDiskUsage').result);
  } finally {
    Date.now = realNow;
  }
});

test('the command catalog knows a session by its live state, its cached row or the hint it was given', async () => {
  const ctx = await fresh();
  const catalogDeps = ctx.first('register', 'ipc/commands').args[1]();
  const commandCatalogContext = (/** @type {string} */ sessionId, /** @type {string | null} */ hint) => h.record(catalogDeps.commandCatalogContext(sessionId, hint));
  const sessions = sessionsOf(ctx);
  assert.deepEqual(commandCatalogContext('none', null), { runtime: 'claude', isPlainTerminal: false, transcript: null, projectPath: null, addDirs: [] });
  assert.equal(commandCatalogContext('none', 'terminal').isPlainTerminal, true);
  assert.equal(commandCatalogContext('none', 'codex').runtime, 'codex');
  assert.equal(commandCatalogContext('none', 'unknown-cli').runtime, 'claude');
  sessions.set('live', { runtime: 'opencode', projectPath: '/live', launchAddDirs: ['/more'], claudeAccount: null, realSessionId: 'row-1' });
  state.rows.set('row-1', { sessionId: 'row-1', folder: '-live', runtime: 'claude', projectPath: '/row' });
  const live = commandCatalogContext('live', null);
  assert.deepEqual([live.runtime, live.projectPath, live.addDirs, live.isPlainTerminal], ['opencode', '/live', ['/more'], false]);
  assert.match(String(live.transcript), /-live\/row-1\.jsonl$/);
  sessions.set('terminal-session', { isPlainTerminal: true, realSessionId: 'row-1' });
  const plain = commandCatalogContext('terminal-session', null);
  assert.deepEqual([plain.isPlainTerminal, plain.transcript], [true, null]);
  assert.equal('otherCli' in plain, false);
  sessions.set('other-cli', { isPlainTerminal: true, otherCli: { id: 'mine', name: 'Mine' } });
  assert.deepEqual(commandCatalogContext('other-cli', null).otherCli, { id: 'mine', name: 'Mine' });
  state.rows.set('odd', { sessionId: 'odd', runtime: 'claude', projectPath: '/odd' });
  assert.equal(commandCatalogContext('odd', null).transcript, null);
  const other = tmpDir('account');
  const accounts = ctx.first('createClaudeAccounts').result;
  accounts.remember(other);
  sessions.set('acct', { claudeAccount: other, realSessionId: 'row-1' });
  assert.equal(commandCatalogContext('acct', null).configDir, other);
  sessions.set('home', { claudeAccount: 'default' });
  assert.equal('configDir' in commandCatalogContext('home', null), false);
  accounts.forget(other);
  sessions.clear();
  state.rows.clear();
});

test('the session map finds the pages of the running sessions, from their processes and the ports they listen on', async () => {
  const ctx = await fresh();
  Object.assign(ctx.first('createProcessMonitor').result, {
    snapshot: async () => new Map([[301, { pid: 301, ppid: 1, name: 'node', rssBytes: 1 }]]),
    openPorts: async () => [{ pid: 301, port: 4321 }],
  });
  sessionsOf(ctx).set('served', { exited: false, pty: { pid: 301 } });
  // One with no process yet has nothing to look into.
  sessionsOf(ctx).set('starting', { exited: false, pty: {} });
  /** @type {string[]} */
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (address) => {
    asked.push(String(address));
    return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
  };
  try {
    const things = h.list(h.record(await ctx.invoke('get-session-map', ['served', 'starting'], [])).things).map((thing) => h.record(thing));
    assert.deepEqual(
      things.map((thing) => [thing.sessionId, thing.kind, thing.name, thing.note]),
      [['served', 'page', 'localhost:4321', 'node']],
    );
    assert.deepEqual(asked, ['http://localhost:4321/']);
  } finally {
    globalThis.fetch = realFetch;
    sessionsOf(ctx).clear();
  }
});
