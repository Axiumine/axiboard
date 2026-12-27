// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/hc-link.ts, through the engine and a fake herdr-core: how a connection is made and ended, what happens
// after the tries to make it again have all failed, and how long a call may wait. (The tries themselves, one
// terminal after the other, are in test/hc-engine.test.js.)
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const childProcess = require('node:child_process');
const { PassThrough } = require('node:stream');
const { fakeCore, turns, soon, follow, reconnectingEngine, quiet } = require('../testing/hc-fake-core');

const { createHcEngine } = require(srcPaths.file('hc-engine'));

/** A connection that never says a word, and whether it was ended. */
function silentConnection() {
  const conn = {
    input: new PassThrough().resume(),
    output: new PassThrough(),
    killed: false,
    kill() {
      conn.killed = true;
    },
  };
  return conn;
}

/** Every timer the engine asks for is held, so nothing waits and nothing fires on its own. */
function holdTimers(t) {
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    delays.push(ms);
    return fn;
  });
  return delays;
}

test('a first connection that fails leaves nothing behind: its process is ended, and no tries begin', async (t) => {
  const delays = holdTimers(t);
  const core = fakeCore({ generation: 2 });
  const conn = {
    ...core.connect(),
    killed: false,
    kill() {
      conn.killed = true;
    },
  };
  await assert.rejects(createHcEngine({ connect: () => conn, log: quiet }), /generation 2/);
  await turns();
  assert.equal(conn.killed, true);
  assert.deepEqual(delays, []);
});

test('a first connection whose core says no hello fails after the limit of a dial, and is ended', async (t) => {
  const delays = holdTimers(t);
  const conn = silentConnection();
  await assert.rejects(createHcEngine({ connect: () => conn, log: quiet, timing: { dialLimit: 30, callLimit: 60000 } }), (error) => error.kind === 'timeout' && error.sent === true && /did not answer hello in time/.test(error.message));
  assert.equal(conn.killed, true);
  assert.deepEqual(delays, [], 'a connection that was never made is not made again');
});

test('a subscription that is never answered fails the dial too', async (t) => {
  holdTimers(t);
  const core = fakeCore({ onCall: (msg) => msg.method === 'events.subscribe' });
  const conn = {
    ...core.connect(),
    killed: false,
    kill() {
      conn.killed = true;
    },
  };
  await assert.rejects(createHcEngine({ connect: () => conn, log: quiet, timing: { dialLimit: 30, callLimit: 60000 } }), /did not answer events.subscribe in time/);
  assert.equal(conn.killed, true);
});

test('a call that gets no answer fails with a kind of its own, and the connection is made again', async (t) => {
  const w = await reconnectingEngine(t, [{ onCall: (msg) => msg.method === 'probe' }], { timing: { callLimit: 30 } });
  const stuck = await follow(w.engine._call('probe'), 'the call')();
  assert.deepEqual([stuck.error.kind, stuck.error.sent], ['timeout', true]);
  assert.match(stuck.error.message, /did not answer probe in time/);
  assert.equal(w.engine.isConnected(), false, 'the hung connection is ended');
  await soon(() => w.timers.length === 1, 'the tries begin');
  await w.fireTimer();
  await w.reconnected();
  assert.equal(w.engine.isConnected(), true);
  assert.equal(w.connections[0].killed, true, 'the process of the hung connection is ended');
  w.engine.close();
});

test('the calls pending on a connection that hangs fail with it, and one made later waits for the new connection', async (t) => {
  const w = await reconnectingEngine(t, [{ onCall: (msg) => msg.method === 'probe' || msg.method === 'other' }], { timing: { callLimit: 30 } });
  const first = follow(w.engine._call('probe'), 'the first call');
  const second = follow(w.engine._call('other'), 'the second call');
  assert.equal((await first()).error.kind, 'timeout');
  assert.deepEqual([(await second()).error.kind, (await second()).error.sent], ['disconnected', true]);
  const later = follow(w.engine._call('probe'), 'a call after the drop');
  await turns();
  assert.equal(w.connections.length, 1, 'it waits for the tries');
  await w.fireTimer();
  assert.equal((await later()).error, undefined);
  w.engine.close();
});

test('a start that gets no answer is looked for when the connection is back: not there, its program may be running and the session ends lost; a start that is answered is not held back', async (t) => {
  const w = await reconnectingEngine(t, [{ onCall: (msg) => msg.method === 'terminal.run' }], { timing: { callLimit: 40 } });
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit((info) => exits.push(info));
  await soon(() => w.timers.length === 1, 'the tries begin');
  assert.deepEqual(exits, [], 'the start is not ended before the core has been asked');
  await w.fireTimer();
  await soon(() => exits.length === 1, 'the start fails');
  assert.deepEqual(exits, [{ exitCode: 1, signal: undefined, lost: true }]);
  const again = await w.open();
  assert.notEqual(again.channel, null);
  w.engine.close();
});

test('after every try has failed, a start makes new tries, and works when they succeed', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('throws')]);
  const first = await w.open();
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual(first.exits, [{ exitCode: 0, signal: undefined, lost: true }]);
  assert.equal(w.engine.isConnected(), false);
  const late = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'late' } });
  await soon(() => w.timers.length === 1, 'new tries begin');
  assert.equal(w.engine.isConnected(), false);
  await w.fireTimer();
  await soon(() => late.channel !== null, 'the new terminal is attached');
  assert.equal(w.engine.isConnected(), true);
  assert.deepEqual(w.delays.slice(-1), [500], 'the waits start from the first');
  assert.deepEqual(w.callsOn(7), ['list', 'run late', 'attach t2']);
  w.engine.close();
});

test('after every try has failed, a list starts new tries, and a call that does not wait does not', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('throws')]);
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  const ignored = await follow(w.engine._call('probe', {}, { wait: false }), 'a call that does not wait')();
  assert.match(ignored.error.message, /connection closed/);
  await turns();
  assert.equal(w.timers.length, 0, 'it made no tries');
  const listed = follow(w.engine.list(), 'the list');
  await soon(() => w.timers.length === 1, 'new tries begin');
  await w.fireTimer();
  assert.deepEqual((await listed()).value, []);
  w.engine.close();
});

test('a reconnection can be asked for, once, and only when the connection is lost', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('throws')]);
  w.engine.reconnectIfLost();
  await turns();
  assert.equal(w.timers.length, 0, 'a connection that is there is left alone');
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  w.engine.reconnectIfLost();
  w.engine.reconnectIfLost();
  await soon(() => w.timers.length === 1, 'new tries begin');
  await turns();
  assert.equal(w.timers.length, 1, 'the second ask joins the first');
  await w.fireTimer();
  await w.reconnected();
  assert.equal(w.engine.isConnected(), true);
  w.engine.close();
});

test('the connection that is replaced is ended with its process, and the one in use is not until the engine closes', async (t) => {
  const w = await reconnectingEngine(t);
  await w.open();
  await w.drop();
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(
    w.connections.map((connection) => connection.killed),
    [true, false],
  );
  w.engine.close();
  assert.deepEqual(
    w.connections.map((connection) => connection.killed),
    [true, true],
  );
});

test('a connection that fails during the tries is ended with its process at once', async (t) => {
  const w = await reconnectingEngine(t, [{}, 'ends', 'silent', {}], { timing: { dialLimit: 30 } });
  await w.open();
  await w.drop();
  await w.fireTimer();
  assert.equal(w.connections[1].killed, true, 'one that ends before it says hello');
  await w.fireTimer();
  await soon(() => w.timers.length === 1, 'the hello is not answered in time');
  assert.equal(w.connections[2].killed, true, 'one that never says hello');
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(
    w.connections.map((connection) => connection.killed),
    [true, true, true, false],
  );
  w.engine.close();
});

test('a connection that drops as soon as the terminals are attached does not start the waits over: after six, they are lost', async (t) => {
  const dropOnAttach = {
    onCall: (msg, { core }) => {
      if (msg.method !== 'terminal.attach') return false;
      core.toEngine.end();
      return true;
    },
  };
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill(dropOnAttach)]);
  const pty = await w.open();
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual(w.delays, [500, 1000, 2000, 5000, 5000, 10000]);
  assert.deepEqual(pty.exits, [{ exitCode: 0, signal: undefined, lost: true }]);
  assert.deepEqual([w.timers, w.connections.length], [[], 7]);
});

test('a connection that lasted starts the waits over when it drops', async (t) => {
  const held = [];
  const w = await reconnectingEngine(t, [{}, { onCall: (msg) => msg.method === 'terminal.attach' && held.push(msg) > 0 }], { timing: { stableAfter: 0 } });
  await w.open();
  await w.drop();
  await w.fireTimer();
  await soon(() => held.length === 1, 'the terminal is being attached');
  await w.drop();
  assert.deepEqual(w.delays, [500, 500], 'the first wait again, as for any drop');
  await w.fireTimer();
  await w.reconnected();
  w.engine.close();
});

test('an attach that fails, on a connection that drops before the next pass, is left to the next connection', async (t) => {
  const busy = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.attach' || msg.params.terminal !== 't1') return false;
      fail('busy', 'try later');
      return true;
    },
  };
  const w = await reconnectingEngine(t, [{}, busy]);
  const [a, b] = [await w.open(), await w.open()];
  await w.drop();
  await w.fireTimer();
  await soon(() => w.timers.length === 1, 'it waits to try again');
  w.connections[1].drop();
  await turns();
  await w.fireTimer();
  await soon(() => w.timers.length === 1, 'the tries go on');
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual([a.exits, b.exits], [[], []], 'nothing is lost');
  assert.deepEqual([a.channel, b.channel], [w.connections[2].channelOf('t1'), w.connections[2].channelOf('t2')]);
  assert.deepEqual(w.delays, [500, 500, 1000]);
  w.engine.close();
});

test('a terminal that was closed, or has ended, while an attach waits to be tried again is not attached', async (t) => {
  const busy = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.attach') return false;
      fail('busy', 'try later');
      return true;
    },
  };
  const w = await reconnectingEngine(t, [{}, busy]);
  const [closed, over] = [await w.open(), await w.open()];
  await w.drop();
  await w.fireTimer();
  await soon(() => w.timers.length === 1, 'it waits to try again');
  closed.detach();
  over._finish({});
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach t2', 'probe']);
  assert.deepEqual(over.exits, [{ exitCode: 0, signal: undefined }]);
  w.engine.close();
});

test('the process of the core: a stream that fails is logged and thrown nowhere, and closing ends the process', async (t) => {
  const core = fakeCore();
  const conn = core.connect();
  const child = Object.assign(new EventEmitter(), {
    stdin: conn.input,
    stdout: conn.output,
    stderr: new PassThrough(),
    killed: false,
    kill() {
      child.killed = true;
    },
  });
  const spawned = [];
  t.mock.method(childProcess, 'spawn', (...args) => {
    spawned.push(args);
    return child;
  });
  const logged = [];
  const log = { ...quiet, warn: (...args) => logged.push(['warn', ...args.map(String)]), error: (...args) => logged.push(['error', ...args.map(String)]) };
  const engine = await createHcEngine({ binary: '/opt/hc/herdr-core', env: { HC_SESSION: 'test' }, log });
  assert.deepEqual(spawned[0].slice(0, 2), ['/opt/hc/herdr-core', ['connect']]);
  assert.deepEqual([spawned[0][2].windowsHide, spawned[0][2].env], [true, { HC_SESSION: 'test' }]);
  for (const stream of ['stdin', 'stdout', 'stderr']) assert.doesNotThrow(() => child[stream].emit('error', new Error(`${stream} broke: EPIPE`)));
  assert.doesNotThrow(() => child.emit('error', new Error('spawn failed')));
  assert.deepEqual(logged, [
    ['warn', '[hc] connection stream failed', 'Error: stdin broke: EPIPE'],
    ['warn', '[hc] connection stream failed', 'Error: stdout broke: EPIPE'],
    ['warn', '[hc] connection stream failed', 'Error: stderr broke: EPIPE'],
    ['error', '[hc] connect failed', 'Error: spawn failed'],
  ]);
  engine.close();
  assert.equal(child.killed, true);
});
