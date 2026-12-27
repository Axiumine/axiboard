// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language server manager (lsp/manager.ts), the part that ends things: a
// server that stops after a while, makes room, crashes, is restarted, is
// closed with its window or killed when the app quits.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tick, makeManager, states, rpc } = require('../testing/lsp-manager-rig');

const { IDLE_MS, MAX_SERVERS, CRASH_LIMIT, CRASH_WINDOW_MS } = require(srcPaths.file('lsp/manager'));

const GRACE_MS = 2000;
const methods = (child) => child.received.map((message) => message.method).filter(Boolean);

/** Opens a Go file in the window `ownerId`, and lets the client say initialize. */
async function openFor(rig, ownerId) {
  const info = await rig.manager.open({ ownerId, filePath: '/code/a.go' });
  rig.manager.fromClient(ownerId, info.sessionId, rpc({ id: 0, method: 'initialize', params: {} }));
  return info.sessionId;
}

// --- stopping ---

test('the idle timer stops a server with no file open, and leaves one that has a file', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  const idle = rig.timers.find((timer) => timer.ms === IDLE_MS);
  rig.manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  idle.fn();
  assert.deepEqual(methods(rig.children[0]), ['initialize', 'textDocument/didOpen']);
  rig.manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didClose', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  const next = rig.timers.filter((timer) => timer.ms === IDLE_MS && !timer.cleared).at(-1);
  next.fn();
  assert.deepEqual(methods(rig.children[0]).slice(-2), ['shutdown', 'exit']);
  rig.children[0].emit('exit', 0, null);
  assert.deepEqual(states(rig.sent).at(-1), { state: 'stopped', message: 'Stopped: no file open for a while' });
  assert.equal(rig.manager.sessionFor(sessionId), null);
});

test('stopping asks the server to shut down, then terminates it, then kills it, and exiting cancels both', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  const [child] = rig.children;
  let ended = 0;
  const realEnd = child.stdin.end.bind(child.stdin);
  child.stdin.end = () => {
    ended++;
    return realEnd();
  };
  const closing = rig.manager.close(1, sessionId);
  assert.equal(ended, 1);
  assert.deepEqual(methods(child).slice(-2), ['shutdown', 'exit']);
  const kills = rig.timers.filter((timer) => timer.ms === GRACE_MS || timer.ms === GRACE_MS * 2);
  assert.deepEqual(
    kills.map((timer) => timer.ms),
    [GRACE_MS, GRACE_MS * 2],
  );
  assert.equal(rig.manager.list()[0].sessionId, sessionId, 'the session stays listed until the process exits');
  kills[0].fn();
  kills[1].fn();
  assert.deepEqual(child.killed, ['SIGTERM', 'SIGKILL']);
  await closing;
  assert.deepEqual(states(rig.sent).at(-1), { state: 'stopped', message: 'Closed' });
  assert.ok(
    kills.every((timer) => timer.cleared),
    'the exit cancels the kill timers',
  );
  assert.deepEqual(rig.manager.list(), []);
});

test('a second stop of a session that is stopping gives the same promise', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  const first = rig.manager.close(1, sessionId);
  const sentBefore = rig.children[0].received.length;
  const second = rig.manager.close(1, sessionId);
  await tick();
  assert.equal(rig.children[0].received.length, sentBefore, 'no second shutdown');
  rig.children[0].emit('exit', 0, null);
  await Promise.all([first, second]);
});

test('a server that cannot be told to stop, or killed, does not make the stop fail', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  const [child] = rig.children;
  child.stdin.end = () => {
    throw new Error('already closed');
  };
  child.kill = () => {
    throw new Error('already gone');
  };
  const closing = rig.manager.close(1, sessionId);
  for (const timer of rig.timers.filter((t) => t.ms === GRACE_MS || t.ms === GRACE_MS * 2)) timer.fn();
  child.emit('exit', 0, null);
  await closing;
  assert.equal(rig.manager.sessionFor(sessionId), null);
});

test("closing a session that has no process, or is not the window's, changes nothing or just ends it", async () => {
  const failing = makeManager({
    spawn: () => {
      throw new Error('ENOENT');
    },
  });
  const info = await failing.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  await failing.manager.close(2, info.sessionId);
  await failing.manager.close(1, 'lsp-404');
  assert.equal(failing.manager.list().length, 1);
  await failing.manager.close(1, info.sessionId);
  assert.deepEqual(states(failing.sent).at(-1), { state: 'stopped', message: 'Closed' });
  assert.deepEqual(failing.manager.list(), []);
});

// --- making room ---

test('when MAX_SERVERS run, the idle one used least recently makes room, and none is stopped when all have files open', async () => {
  const rig = makeManager();
  const ids = [];
  for (let owner = 1; owner <= MAX_SERVERS; owner++) {
    rig.clock.now += 1000;
    ids.push(await openFor(rig, owner));
  }
  rig.clock.now += 1000;
  rig.manager.fromClient(1, ids[0], rpc({ method: 'workspace/didChangeConfiguration', params: {} }));
  rig.clock.now += 1000;
  const extra = await rig.manager.open({ ownerId: 99, filePath: '/code/a.go' });
  assert.ok(extra.sessionId);
  assert.deepEqual(
    rig.children[1].received.slice(-2).map((message) => message.method),
    ['shutdown', 'exit'],
  );
  assert.equal(methods(rig.children[0]).includes('shutdown'), false, 'the first one was used again, so it stays');
  rig.children[1].emit('exit', 0, null);
  assert.deepEqual(
    states(rig.sent).filter((s) => s.state === 'stopped'),
    [{ state: 'stopped', message: 'Closed to make room for another language server' }],
  );
});

test('no room is made when every server has a file open', async () => {
  const rig = makeManager();
  for (let owner = 1; owner <= MAX_SERVERS; owner++) {
    const id = await openFor(rig, owner);
    rig.manager.fromClient(owner, id, rpc({ method: 'textDocument/didOpen', params: { textDocument: { uri: `file:///code/${owner}.go` } } }));
  }
  assert.deepEqual(await rig.manager.open({ ownerId: 99, filePath: '/code/a.go' }), { unavailable: 'too-many', projectId: 'p1', serverId: 'go', label: 'Go', languageId: 'go' });
  assert.equal(rig.children.length, MAX_SERVERS);
});

// --- crashes and restarts ---

test('a server that exits on its own starts again and says why', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  rig.children[0].emit('exit', 2, null);
  await tick();
  await tick();
  assert.equal(rig.children.length, 2);
  assert.ok(rig.logs.includes('[lsp go] exited with code 2'));
  assert.deepEqual(states(rig.sent).at(-1), { state: 'restarted', message: 'The server exited with code 2 and started again' });
  rig.children[1].emit('exit', null, 'SIGSEGV');
  await tick();
  await tick();
  assert.deepEqual(states(rig.sent).at(-1), { state: 'restarted', message: 'The server killed (SIGSEGV) and started again' });
  assert.equal(rig.manager.sessionFor(sessionId).crashes.length, 2);
});

test('crashes older than a minute do not count against the limit', async () => {
  const rig = makeManager();
  await openFor(rig, 1);
  for (let crash = 0; crash < CRASH_LIMIT * 2; crash++) {
    rig.children.at(-1).emit('exit', 1, null);
    await tick();
    await tick();
    rig.clock.now += CRASH_WINDOW_MS + 1;
  }
  assert.equal(rig.children.length, CRASH_LIMIT * 2 + 1);
  assert.equal(
    states(rig.sent).some((s) => s.state === 'error'),
    false,
  );
});

test('after CRASH_LIMIT crashes in a minute the server stays down, until a restart', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  for (let crash = 0; crash < CRASH_LIMIT; crash++) {
    rig.children.at(-1).emit('exit', 1, null);
    await tick();
    await tick();
  }
  assert.equal(rig.children.length, CRASH_LIMIT);
  assert.deepEqual(states(rig.sent).at(-1), { state: 'error', message: `The server exited with code 1 ${CRASH_LIMIT} times in a minute` });
  assert.ok(
    rig.timers.filter((timer) => timer.ms === IDLE_MS).every((timer) => timer.cleared),
    'no idle stop for a server that is down',
  );
  assert.deepEqual(await rig.manager.restart(1, sessionId), { ok: true });
  assert.equal(rig.children.length, CRASH_LIMIT + 1);
  assert.deepEqual(states(rig.sent).at(-1), { state: 'restarted', message: 'Started again' });
});

test("the exit of a process that is not the session's any more is not a crash", async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  const old = rig.children[0];
  assert.deepEqual(await rig.manager.restart(1, sessionId), { ok: true });
  assert.deepEqual(old.killed, ['SIGTERM']);
  await tick();
  await tick();
  assert.equal(rig.children.length, 2, 'the exit of the old process started nothing');
  assert.deepEqual(rig.manager.sessionFor(sessionId).crashes, []);
  assert.equal(states(rig.sent).filter((s) => s.state === 'restarted').length, 1);
});

test("restart of a server that is not the window's, or is not there, is an error; a process that cannot be killed is let go", async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  assert.deepEqual(await rig.manager.restart(2, sessionId), { error: 'No such language server' });
  assert.deepEqual(await rig.manager.restart(1, 'lsp-404'), { error: 'No such language server' });
  rig.children[0].kill = () => {
    throw new Error('already gone');
  };
  assert.deepEqual(await rig.manager.restart(1, sessionId), { ok: true });
  assert.equal(rig.children.length, 2);
});

// --- a window closes, the app quits ---

test('closeOwner stops the servers of that window only', async () => {
  const rig = makeManager();
  const mine = await openFor(rig, 5);
  const other = await openFor(rig, 6);
  const closing = rig.manager.closeOwner(5);
  assert.deepEqual(methods(rig.children[0]).slice(-2), ['shutdown', 'exit']);
  assert.deepEqual(methods(rig.children[1]), ['initialize']);
  rig.children[0].emit('exit', 0, null);
  await closing;
  assert.equal(rig.manager.sessionFor(mine), null);
  assert.ok(rig.manager.sessionFor(other));
  assert.deepEqual(states(rig.sent).at(-1), { state: 'stopped', message: 'Window closed' });
  assert.deepEqual(await rig.manager.closeOwner(404), []);
});

test('stopAll waits for every server to exit, or gives up after the time it was given', async () => {
  const polite = makeManager();
  await openFor(polite, 1);
  await openFor(polite, 2);
  const done = polite.manager.stopAll();
  for (const child of polite.children) child.emit('exit', 0, null);
  await done;
  assert.deepEqual(polite.manager.list(), []);
  assert.deepEqual(
    states(polite.sent).filter((s) => s.state === 'stopped'),
    [
      { state: 'stopped', message: 'Quit' },
      { state: 'stopped', message: 'Quit' },
    ],
  );

  const stubborn = makeManager();
  await openFor(stubborn, 1);
  let finished = false;
  const waiting = stubborn.manager.stopAll(1234).then(() => {
    finished = true;
  });
  await tick();
  assert.equal(finished, false);
  stubborn.timers.find((timer) => timer.ms === 1234).fn();
  await waiting;
  assert.equal(stubborn.manager.list().length, 1, 'it did not exit, but the app does not wait for it');
  const defaults = makeManager();
  await openFor(defaults, 1);
  void defaults.manager.stopAll();
  assert.ok(defaults.timers.some((timer) => timer.ms === GRACE_MS * 2 + 500));
});

test('killAll terminates what is running at once, whatever it can do, and nothing new reuses those sessions', async () => {
  const rig = makeManager();
  const running = await openFor(rig, 1);
  await openFor(rig, 2);
  await openFor(rig, 3);
  rig.children[1].kill = () => {
    throw new Error('already gone');
  };
  rig.manager.killAll();
  assert.deepEqual(rig.children[0].killed, ['SIGTERM']);
  assert.deepEqual(rig.children[2].killed, ['SIGTERM']);
  assert.ok(rig.timers.filter((timer) => timer.ms === IDLE_MS).every((timer) => timer.cleared));
  rig.children[0].emit('exit', null, 'SIGTERM');
  assert.equal(rig.manager.sessionFor(running), null);
  assert.deepEqual(states(rig.sent).at(-1), { state: 'stopped', message: '' });
  const reopened = await rig.manager.open({ ownerId: 2, filePath: '/code/a.go' });
  assert.notEqual(reopened.sessionId, 'lsp-2', 'a session that is being killed is not reused');
  const failing = makeManager({
    spawn: () => {
      throw new Error('ENOENT');
    },
  });
  await failing.manager.open({ ownerId: 1, filePath: '/code/a.go' });
  failing.manager.killAll();
  assert.equal(failing.manager.list()[0].state, 'error');
});

test('list gives each session with its window, server, folder, state and open documents', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 7);
  rig.manager.fromClient(7, sessionId, rpc({ method: 'textDocument/didOpen', params: { textDocument: { uri: 'file:///code/a.go' } } }));
  assert.deepEqual(rig.manager.list(), [{ sessionId, ownerId: 7, serverId: 'go', folder: '/code', state: 'starting', openDocs: 1 }]);
  assert.equal(rig.manager.sessionFor('lsp-404'), null);
});

test('what the client sends to a session that is stopping is dropped', async () => {
  const rig = makeManager();
  const sessionId = await openFor(rig, 1);
  void rig.manager.close(1, sessionId);
  const before = rig.children[0].received.length;
  rig.manager.fromClient(1, sessionId, rpc({ method: 'textDocument/didOpen', params: { textDocument: { uri: 'u' } } }));
  await tick();
  assert.equal(rig.children[0].received.length, before);
  assert.equal(rig.manager.list()[0].openDocs, 0);
});
