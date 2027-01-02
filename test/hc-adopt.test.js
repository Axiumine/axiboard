// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// main.js's adoption, moved to app/hc-adopt.ts: `run(context)` makes it read its
// state from `context`, as main.js's getter does, and puts its functions on it.
const { createHcAdopt } = require(srcPaths.file('src/main/app/hc-adopt.ts'));
const run = (context) =>
  Object.assign(
    context,
    createHcAdopt(() => context),
  );

/** adoptHcSessions against stubs: `records` is what hc lists. */
async function adopt(records, { active = new Map(), meta = {}, bridgeKeys = new Set() } = {}) {
  const wired = [];
  const ideAdopted = [];
  const adopted = [];
  const claimed = new Set(); // as in the app, where claiming an id again changes nothing
  const removals = [];
  const context = run({
    path,
    fs,
    process: { platform: 'darwin' },
    PROJECTS_DIR: '/nonexistent',
    DEFAULT_HARNESS: 'claude',
    readHead: () => '',
    encodeProjectPath: (p) => p.replace(/\//g, '-'),
    getHarness: (id) => ({ id }),
    getMeta: (id) => meta[id] || null,
    getCachedSession: () => null,
    createTerminalActivity: (opts) => ({ opts }),
    startTerminalActivitySweep: () => {},
    activeSessions: active,
    claimSessionId: (id) => claimed.add(id),
    wireSessionPty: (id, session, harness) => wired.push({ id, harness: harness?.id || null }),
    // The IDE bridge: a session's server is there under the key its labels kept.
    adoptMcpServer: (id, key, port) => {
      ideAdopted.push({ id, key, port });
      return key && bridgeKeys.has(key) ? { key, port } : null;
    },
    log: { info() {}, error() {} },
    hcEngine: {
      list: async () => records,
      adopt: async (record, opts) => {
        adopted.push({ address: record.address, history: opts.history });
        return { address: record.address };
      },
      removeEnded: async () => {
        removals.push(adopted.length);
      },
    },
  });
  await context.adoptHcSessions();
  return { active, wired, adopted, claimed: [...claimed], ideAdopted, removals };
}

test('a kept CLI session is rebuilt from its labels and wired like a new one', async () => {
  const { active, wired, adopted, claimed } = await adopt([
    {
      address: 't3',
      cwd: '/src/api',
      created_ms: 1000,
      labels: { app: 'axiboard', sid: 'abc', kind: 'cli', runtime: 'codex', projectPath: '/src/api', projectId: 'p1', trackId: 't1', openedAt: '5000', pendingTag: 'axiboard_abc', pendingSpawnedAt: '4000' },
    },
  ]);
  const s = active.get('abc');
  assert.equal(s.runtime, 'codex');
  assert.equal(s.isPlainTerminal, false);
  assert.equal(s.projectPath, '/src/api');
  assert.equal(s.projectId, 'p1');
  assert.equal(s.trackId, 't1');
  assert.equal(s._openedAt, 5000);
  assert.deepEqual({ ...s.pendingLaunch }, { tag: 'axiboard_abc', forkFrom: null, projectPath: '/src/api', spawnedAt: 4000 });
  assert.equal(s.mcpServer, null, 'its IDE server went with the Axiboard that started it');
  assert.equal(s.ideLost, false, 'it had none to lose');
  assert.equal(s.exited, false);
  assert.deepEqual(adopted, [{ address: 't3', history: 1000 }]);
  assert.deepEqual(wired, [{ id: 'abc', harness: 'codex' }]);
  assert.deepEqual(claimed, [], 'a Codex session still waits for its id');
});

test('a kept terminal gets its shell back for the activity sweep, and a resumed session its project', async () => {
  const { active, claimed, removals } = await adopt(
    [
      { address: 't1', cwd: '/src/web', labels: { app: 'axiboard', sid: 'term-1', kind: 'terminal', shell: 'fish', projectPath: '/src/web' } },
      { address: 't2', cwd: '/src/api', labels: { app: 'axiboard', sid: 'resumed', kind: 'cli', projectPath: '/src/api', ide: '1' } },
    ],
    { meta: { resumed: { projectId: 'p9', trackId: null } } },
  );
  const term = active.get('term-1');
  assert.equal(term.isPlainTerminal, true);
  assert.equal(term.runtime, null);
  assert.equal(term.activity.opts.shellName, 'fish');
  assert.equal(term.activity.opts.pickedUp, true, 'a command may be running in it already');
  assert.deepEqual(removals, [0], 'the terminals that ended meanwhile are taken away, once');
  const resumed = active.get('resumed');
  assert.equal(resumed.runtime, 'claude');
  assert.equal(resumed.projectFolder, '-src-api');
  assert.equal(resumed.projectId, 'p9');
  assert.equal(resumed.ideLost, true, 'it had an IDE server, gone with the old Axiboard');
  assert.deepEqual(claimed, ['resumed'], "the Claude session's id, not the terminal's");
});

test('a kept terminal of a CLI the user added says which one it runs, and has no busy or idle state', async () => {
  const labels = { app: 'axiboard', kind: 'terminal', shell: 'zsh', projectPath: '/src/web' };
  const { active } = await adopt([
    { address: 't1', cwd: '/src/web', labels: { ...labels, sid: 'mine-1', otherCli: 'mine', otherCliName: 'Mine' } },
    { address: 't2', cwd: '/src/web', labels: { ...labels, sid: 'half', otherCli: 'mine' } },
    { address: 't3', cwd: '/src/web', labels: { ...labels, sid: 'cli', kind: 'cli', otherCli: 'mine', otherCliName: 'Mine' } },
  ]);
  const mine = active.get('mine-1');
  assert.equal(mine.isPlainTerminal, true);
  assert.deepEqual(mine.otherCli, { id: 'mine', name: 'Mine' });
  assert.equal(mine.activity, null);
  const half = active.get('half');
  assert.equal('otherCli' in half, false, 'half a label is a shell');
  assert.equal(half.activity.opts.shellName, 'zsh');
  assert.equal('otherCli' in active.get('cli'), false);
});

test('a kept session with an IDE server in the bridge gets it back; one started before the bridge has none', async () => {
  const { active, ideAdopted } = await adopt(
    [
      { address: 't1', cwd: '/src/a', labels: { app: 'axiboard', sid: 'kept', kind: 'cli', projectPath: '/src/a', ide: '1', ideKey: 'k1', idePort: '49746' } },
      { address: 't2', cwd: '/src/b', labels: { app: 'axiboard', sid: 'older', kind: 'cli', projectPath: '/src/b', ide: '1' } },
      { address: 't3', cwd: '/src/c', labels: { app: 'axiboard', sid: 'no-ide', kind: 'cli', projectPath: '/src/c' } },
    ],
    { bridgeKeys: new Set(['k1']) },
  );
  assert.deepEqual(ideAdopted, [
    { id: 'kept', key: 'k1', port: 49746 },
    { id: 'older', key: undefined, port: 0 },
  ]);
  assert.deepEqual([active.get('kept').mcpServer, active.get('kept').ideLost], [{ key: 'k1', port: 49746 }, false]);
  assert.deepEqual([active.get('older').mcpServer, active.get('older').ideLost], [null, true]);
  assert.deepEqual([active.get('no-ide').mcpServer, active.get('no-ide').ideLost], [null, false]);
});

test('a session already known, or a record with no session id, is left alone', async () => {
  const known = { pty: 'mine' };
  const { active, adopted } = await adopt(
    [
      { address: 't1', labels: { app: 'axiboard', sid: 'here' } },
      { address: 't2', labels: { app: 'axiboard' } },
    ],
    { active: new Map([['here', known]]) },
  );
  assert.equal(active.get('here'), known);
  assert.equal(active.size, 1);
  assert.deepEqual(adopted, []);
});
