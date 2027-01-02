// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of ipc-sessions-terminals.coverage.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { recorder } = require('../testing/ipc-recorder');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { sessionsRig, load } = require('./helpers/ipc-sessions-terminals-coverage-world');
const { sessionLaunches } = load('app/session-launches');

test('the reading channels answer the message of a read that failed', async () => {
  const { rec } = sessionsRig();
  assert.deepEqual(await rec.invoke('read-session-jsonl', 'bad'), { error: 'cannot read' });
  assert.deepEqual(await rec.invoke('get-session-last-message', 'bad'), { error: 'cannot read' });
  assert.deepEqual(await rec.invoke('read-session-entries', 'bad', 0), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-tail', 'bad', 3), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-end', 'bad', 3), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-place', 'bad', 10, 3, 1), { error: 'cannot read since' });
  assert.deepEqual(await rec.invoke('read-session-before', 'bad', 1, 3), { error: 'cannot read since' });
});

test('get-session-states reports the states of every live PTY, once those kept from before are picked up', async () => {
  const activeSessions = new Map([['a', { pty: {} }]]);
  const kept = Promise.withResolvers();
  const states = sessionsRig({ activeSessions, sessionsReady: kept.promise }).rec.invoke('get-session-states');
  activeSessions.set('b', { pty: {} });
  kept.resolve();
  assert.deepEqual(await states, { count: 2 });
});

test('get-session-launch gives a window what main kept of the start of a session, or none', () => {
  const { rec } = sessionsRig();
  sessionLaunches.remember('started-1', { initialPrompt: 'go', launch: { parent: 'boss' } });
  sessionLaunches.remember('s1', { initialPrompt: 'go' });
  assert.deepEqual(rec.invoke('get-session-launch', 'started-1'), { options: { initialPrompt: 'go' } });
  assert.equal(rec.invoke('get-session-launch', 'never-started'), null);
  assert.equal(rec.invoke('get-session-launch', 's1'), null, 'it has a transcript: a row in the cache');
  assert.equal(rec.invoke('get-session-launch', 7), null);
});

test('the launches kept in the database come back as the handlers are registered; a database that fails is logged and costs nothing', () => {
  const database = memoryDatabase();
  const { createLaunchStore } = load('app/session-launch-store');
  createLaunchStore(database, { error: () => {} }).save('back-1', { initialPrompt: 'the first prompt', forkFrom: 'src' }, 'hc');
  const { rec, log } = sessionsRig({ dbModule: { ...sessionsRig().ctx.dbModule, database } });
  assert.deepEqual(rec.invoke('get-session-launch', 'back-1'), { options: { initialPrompt: 'the first prompt', forkFrom: 'src' } });
  assert.deepEqual(log, []);
  rec.invoke('forget-session-launch', 'back-1');
  assert.deepEqual(database.prepare('SELECT sessionId FROM session_launches').all(), [], 'and goes from the database');
  const failing = sessionsRig({ dbModule: { ...sessionsRig().ctx.dbModule, database: undefined } });
  assert.deepEqual(
    failing.log.map((entry) => entry.slice(0, 2)),
    [['error', '[session-launches] they are not kept across a restart']],
  );
  assert.equal(failing.rec.invoke('get-session-launch', 'back-1'), null);
});

test('forget-session-launch lets go of what main kept of the start of a session whose row the user dismissed', () => {
  const { rec } = sessionsRig();
  sessionLaunches.remember('dismissed-1', { initialPrompt: 'go' });
  assert.equal(rec.invoke('forget-session-launch', 'dismissed-1'), undefined);
  assert.equal(rec.invoke('get-session-launch', 'dismissed-1'), null);
  assert.equal(rec.invoke('forget-session-launch', 7), undefined);
});

test('session-notices are published and handed to the alerts', () => {
  const { rec, log } = sessionsRig();
  rec.send('session-notices', [{ id: 'n' }]);
  assert.deepEqual(log, [
    ['publish', [{ id: 'n' }]],
    ['alerts', [{ id: 'n' }]],
  ]);
});

test('front-session records the session in front only when the main window says so', () => {
  const main = { webContents: { id: 'main' } };
  const { rec, log, ctx } = sessionsRig({ mainWindow: main });
  rec.sendWith('front-session', { sender: main.webContents }, 's1');
  assert.equal(ctx.frontSessionId, 's1');
  rec.sendWith('front-session', { sender: main.webContents }, 7);
  assert.equal(ctx.frontSessionId, null);
  rec.sendWith('front-session', { sender: { id: 'other' } }, 's2');
  rec.sendWith('front-session', null, 's2');
  assert.equal(ctx.frontSessionId, null);
  assert.deepEqual(log, ['refresh', 'refresh']);
  const without = sessionsRig({ mainWindow: null });
  without.rec.sendWith('front-session', { sender: main.webContents }, 's1');
  assert.deepEqual([without.ctx.frontSessionId, without.log], [null, []]);
});

test('launch-session hands the spec to the launcher, an empty one when there is none, as one of the phone', async () => {
  const { rec } = sessionsRig();
  assert.deepEqual(await rec.invoke('launch-session', { cli: 'claude' }), { launched: { cli: 'claude' }, trusted: { origin: 'phone' } });
  assert.deepEqual(await rec.invoke('launch-session', null), { launched: {}, trusted: { origin: 'phone' } });
  assert.deepEqual(await rec.invoke('launch-session', {}, 'terminal'), { launched: {}, trusted: { origin: 'terminal' } });
});

// --- terminals ---

function terminalsRig(activeSessions, sessionsReady = Promise.resolve()) {
  const rec = recorder();
  const typed = [];
  load('ipc/terminals').register(rec.ipcMain, {
    activeSessions,
    sessionsReady,
    squadDelivery: { onUserInput: (id, data) => typed.push([id, data]) },
    terminalEngineStatus: { engine: 'xterm' },
  });
  return { rec, typed };
}

test('get-active-terminals lists the plain terminals that are still alive, with their project', async () => {
  const activeSessions = new Map([
    ['t1', { isPlainTerminal: true, projectPath: '/p', projectId: 'p1', trackId: 'tr', pty: {} }],
    ['t2', { isPlainTerminal: true, pty: {} }],
    ['t3', { isPlainTerminal: true, exited: true, pty: {} }],
    ['s1', { pty: {} }],
  ]);
  const { rec } = terminalsRig(activeSessions);
  assert.deepEqual(await rec.invoke('get-active-terminals'), [
    { sessionId: 't1', projectPath: '/p', projectId: 'p1', trackId: 'tr' },
    { sessionId: 't2', projectPath: undefined, projectId: null, trackId: null },
  ]);
});

test('get-terminal-engine answers the status of the engine', () => {
  assert.deepEqual(terminalsRig(new Map()).rec.invoke('get-terminal-engine'), { engine: 'xterm' });
});

test('terminal-input writes to the PTY of a live session, and tells the squad delivery what the user typed', () => {
  const writes = [];
  const pty = { write: (data) => writes.push(data) };
  const activeSessions = new Map([
    ['s1', { pty }],
    ['s2', { pty, realSessionId: 'real-2' }],
    ['s3', { pty, exited: true }],
  ]);
  const { rec, typed } = terminalsRig(activeSessions);
  rec.send('terminal-input', 's1', 'a');
  rec.send('terminal-input', 's2', 'b');
  rec.send('terminal-input', 's3', 'c');
  rec.send('terminal-input', 'nope', 'd');
  assert.deepEqual(writes, ['a', 'b']);
  assert.deepEqual(typed, [
    ['s1', 'a'],
    ['real-2', 'b'],
  ]);
});

// The Stop of a terminal whose process is known: nothing of its tree is left, as with the Task Manager's Stop.
const stopRig = (stopTree, session) => sessionsRig({ processMonitor: { stopTree }, activeSessions: new Map([['s1', session]]) });

test('stop-session closes the terminal through the stop of its process tree', async () => {
  const killed = [];
  const session = { pty: { pid: 41, kill: () => killed.push('kill') } };
  const asked = [];
  const { rec } = stopRig(async (pid, stop) => {
    asked.push(pid);
    assert.deepEqual(killed, []);
    await stop();
    return { ok: true };
  }, session);
  assert.deepEqual(await rec.invoke('stop-session', 's1'), { ok: true });
  assert.deepEqual([asked, killed, session.stopRequested], [[41], ['kill'], true]);
});

test('stop-session logs what of the tree could not be stopped, and fails when the terminal cannot be closed', async () => {
  const left = stopRig(
    async (_pid, stop) => {
      await stop();
      return { ok: false, error: 'could not list' };
    },
    { exited: false, pty: { pid: 41, kill() {} } },
  );
  assert.deepEqual(await left.rec.invoke('stop-session', 's1'), { ok: true });
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.deepEqual(
    left.log.filter(([kind]) => kind === 'error'),
    [['error', '[stop-session]', 'could not list']],
  );

  const stuck = stopRig(
    async (_pid, stop) => {
      await stop();
      return { ok: true };
    },
    {
      pty: {
        pid: 41,
        kill: () => {
          throw new Error('no pty');
        },
      },
    },
  );
  await assert.rejects(stuck.rec.invoke('stop-session', 's1'), /no pty/);

  const broken = stopRig(
    async () => {
      throw new Error('no table');
    },
    { pty: { pid: 41, kill() {} } },
  );
  await assert.rejects(broken.rec.invoke('stop-session', 's1'), /no table/);
});

test('a session that ended meanwhile is not closed again', async () => {
  const session = { exited: false, pty: { pid: 41, kill: () => assert.fail('killed') } };
  const { rec } = stopRig(async (_pid, stop) => {
    session.exited = true;
    await stop();
    return { ok: true };
  }, session);
  assert.deepEqual(await rec.invoke('stop-session', 's1'), { ok: true });
});

test('stop-session never takes the tree of process 1, nor that of an OpenCode terminal', () => {
  for (const session of [{ pty: { pid: 1, kill() {} } }, { runtime: 'opencode', pty: { pid: 41, kill() {} } }]) {
    const { rec } = stopRig(() => assert.fail('a tree was taken'), session);
    assert.deepEqual(rec.invoke('stop-session', 's1'), { ok: true });
  }
});
