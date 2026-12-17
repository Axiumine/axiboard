// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const { inspect } = require('node:util');
const { waitUntil } = require('../testing/wait-until');

const { createHcEngine, hcSessionName, frameBytes, KIND } = require(srcPaths.file('hc-engine'));

const { fakeCore, turns, soon, follow, reconnectingEngine } = require('../testing/hc-fake-core');

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
// Waits with a deadline, not a count of short sleeps: a loaded machine stretches each one.
const until = async (fn) => { await waitUntil(fn, { interval: 10 }); assert.ok(fn(), 'condition never held'); };

test('each data dir gets its own hc session name', () => {
  assert.equal(hcSessionName(null), 'axiboard');
  const a = hcSessionName('/tmp/a');
  assert.match(a, /^axiboard-[0-9a-f]{8}$/);
  assert.notEqual(a, hcSessionName('/tmp/b'));
  assert.equal(a, hcSessionName('/tmp/a'));
});

/**
 * A start that fails once its connection is open leaves the engine reconnecting
 * (dial keeps the wire before hello): its retries, on real timers, would go on
 * for 23 s and land in a later test that mocks setTimeout, which would fire
 * them as its own. The test holds them, so they never fire anywhere.
 */
const RECONNECT_DELAYS = new Set([500, 1000, 2000, 5000, 10000]);
function holdReconnects(t) {
  const realSetTimeout = globalThis.setTimeout;
  const held = [];
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => {
    if (RECONNECT_DELAYS.has(ms)) { held.push(fn); return fn; }
    return realSetTimeout(fn, ms, ...args);
  });
  return held;
}

test('a core of another protocol generation is refused', async (t) => {
  holdReconnects(t);
  const core = fakeCore({ generation: 2 });
  await assert.rejects(createHcEngine({ connect: core.connect, log: quiet }), /generation 2/);
  await turns(); // the end of its stream comes a few turns later, and the drop with it
});

test('spawn runs the program with its labels, attaches, and streams both ways', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/zsh', ['-l', '-i', '-c', 'claude'], { cwd: '/src/app', env: { TERM_PROGRAM: 'iTerm.app' }, cols: 120, rows: 30, labels: { sid: 'abc', projectId: null } });
  const out = [];
  pty.onData(d => out.push(d));
  pty.write('typed before attach\r');
  await until(() => pty.channel !== null);

  const run = core.calls.find(c => c.method === 'terminal.run').params;
  assert.deepEqual(run.argv, ['/bin/zsh', '-l', '-i', '-c', 'claude']);
  assert.equal(run.cwd, '/src/app');
  assert.deepEqual(run.env, { TERM_PROGRAM: 'iTerm.app' });
  assert.deepEqual(run.size, { cols: 120, rows: 30 });
  assert.deepEqual(run.labels, { app: 'axiboard', sid: 'abc' });
  assert.equal(run.no_parent, true);
  assert.equal(pty.pid, 4242);

  // Keys typed before the stream opened go out once it does.
  await until(() => core.frames.some(f => f.kind === KIND.DATA));
  assert.equal(core.frames.find(f => f.kind === KIND.DATA).payload.toString(), 'typed before attach\r');

  // A character split across two frames still arrives whole, and credit goes back.
  const euro = Buffer.from('€');
  core.stream('t1', Buffer.concat([Buffer.from('price '), euro.subarray(0, 1)]));
  core.stream('t1', euro.subarray(1));
  await until(() => out.join('') === 'price €');
  await until(() => core.frames.filter(f => f.kind === KIND.CREDIT).length === 2);

  pty.resize(100, 40);
  await until(() => core.frames.some(f => f.kind === KIND.RESIZE));
  const size = core.frames.find(f => f.kind === KIND.RESIZE).payload;
  assert.deepEqual([size.readUInt16LE(0), size.readUInt16LE(2)], [100, 40]);
  engine.close();
});

test('kill ends the program and reports a signal exit like node-pty', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit(e => exits.push(e));
  await until(() => pty.channel !== null);
  pty.kill();
  await until(() => exits.length === 1);
  assert.deepEqual(exits[0], { exitCode: 0, signal: 1 });
  assert.ok(core.calls.some(c => c.method === 'terminal.kill' && c.params.terminal === 't1'));
  engine.close();
});

test('detach closes the stream without ending the program', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  pty.onExit(e => exits.push(e));
  await until(() => pty.channel !== null);
  const channel = pty.channel;
  pty.detach();
  await until(() => core.frames.some(f => f.kind === KIND.CLOSE && f.channel === channel));
  assert.equal(exits.length, 0);
  assert.ok(!core.calls.some(c => c.method === 'terminal.kill'));
  engine.close();
});

test('a terminal found again is adopted: its first paint arrives with the attach reply', async () => {
  const core = fakeCore();
  core.terminals.push({ address: 't9', state: 'live', labels: { app: 'axiboard', sid: 'kept' }, pid: 77, cols: 120, rows: 30 });
  core.terminals.push({ address: 't10', state: 'live', labels: { app: 'other' }, pid: 78 });
  core.firstPaint.set('t9', '\x18\x1b[H\x1b[2Jstill here');
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const found = await engine.list();
  assert.deepEqual(found.map(t => t.address), ['t9']);
  const out = [];
  const pty = await engine.adopt(found[0], { history: 500 });
  pty.onData(d => out.push(d));
  // The paint came before onData was set, in the same read as the reply: it must not be lost.
  assert.equal(core.calls.find(c => c.method === 'terminal.attach').params.history, 500);
  core.stream('t9', ' and more');
  await until(() => out.join('') === '\x18\x1b[H\x1b[2Jstill here and more');
  engine.close();
});

test('relabel keeps hc in step, and an empty value removes a label', async () => {
  const core = fakeCore();
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'temp', pendingTag: 'x' } });
  await until(() => pty.channel !== null);
  pty.relabel({ sid: 'real', pendingTag: '' });
  await until(() => core.calls.some(c => c.method === 'terminal.label'));
  assert.deepEqual(core.calls.find(c => c.method === 'terminal.label').params, { terminal: 't1', labels: { sid: 'real', pendingTag: '' } });
  assert.deepEqual(pty.labels, { app: 'axiboard', sid: 'real' });
  engine.close();
});

for (const count of [1, 3]) {
  test(`with ${count} open, the reconnection ends and each terminal is attached again once, with its size`, async (t) => {
    const w = await reconnectingEngine(t);
    const ptys = [];
    for (let i = 0; i < count; i += 1) ptys.push(await w.open());
    await w.drop();
    ptys[0].resize(90, 33); // while there is no connection
    await w.fireTimer();
    await w.reconnected();
    assert.deepEqual(w.callsOn(1), ['list', ...ptys.map(pty => `attach ${pty.address}`), 'probe']);
    const attached = w.connections[1].calls.filter(c => c.method === 'terminal.attach').map(c => c.params);
    assert.deepEqual(attached[0], { terminal: 't1', cols: 90, rows: 33, history: 0, resumed: true });
    ptys.forEach((pty, i) => { assert.equal(pty.channel, w.connections[1].channelOf(pty.address)); pty.write(`keys ${i}`); });
    await turns();
    assert.deepEqual(w.typedOn(1), ptys.map((pty, i) => [pty.channel, `keys ${i}`]));
    assert.deepEqual([w.delays, w.timers, w.connections.length], [[500], [], 2]);
    assert.deepEqual(ptys.flatMap(pty => pty.exits), []);
    assert.deepEqual(w.logged, ['[hc] reconnected']);
    w.engine.close();
  });
}

test('with no terminal open, the reconnection is as it always was', async (t) => {
  const w = await reconnectingEngine(t);
  await w.drop();
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'new' } });
  await turns();
  assert.equal(w.connections.length, 1, 'it waits');
  await w.fireTimer();
  await soon(() => pty.channel !== null, 'the new terminal is attached');
  assert.deepEqual(w.callsOn(1), ['list', 'run new', 'attach t1']);
  assert.deepEqual([w.delays, w.timers, w.connections.length], [[500], [], 2]);
  w.engine.close();
});

test('requests made during a reconnection are sent once, in order, after the terminals are attached again', async (t) => {
  const held = [];
  const w = await reconnectingEngine(t, [{}, { onCall: (msg, { go }) => !!msg.params?.resumed && held.push(go) > 0 }]);
  const a = await w.open();
  const b = await w.open();
  await w.drop();
  a.relabel({ sid: 'real' });
  b.kill();
  const listed = follow(w.engine.list(), 'the list');
  const launched = w.engine.spawn('/bin/sh', ['-c', 'claude'], { cwd: '/', labels: { sid: 'new' } });
  await w.fireTimer();
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1'], 'nothing else is sent while it attaches');
  a.relabel({ late: 'x' });
  held[0]();
  await soon(() => held.length === 2, 'the second terminal is attached');
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach t2']);
  held[1]();
  assert.ok((await listed()).value);
  await soon(() => launched.channel !== null, 'the launched terminal is attached');
  // In the order they were made. A launch takes one more step before it asks, so the list comes first.
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach t2', 'label t1', 'kill t2', 'list', 'run new', 'label t1', 'attach t3']);
  w.engine.close();
});

test('what is typed while the terminals are attached again is sent once, in order, to its own terminal', async (t) => {
  const held = [];
  // The new connection gives the first terminal the number the second one had on the old one.
  const w = await reconnectingEngine(t, [{}, { firstChannel: 6, onCall: (msg, { go }) => msg.method === 'terminal.attach' && held.push(go) > 0 }]);
  const a = await w.open();
  const b = await w.open();
  assert.deepEqual([a.channel, b.channel], [5, 6]);
  await w.drop();
  a.write('lost'); // as it always was: with no connection, what is typed goes nowhere
  await w.fireTimer();
  await soon(() => held.length === 1, 'the first terminal is attached');
  for (const pty of [a, b]) { pty.write(`${pty.address}-1 `); pty.write(`${pty.address}-2`); }
  await turns();
  assert.deepEqual(w.typedOn(1), [], 'never on a channel number of the old connection');
  held[0]();
  await soon(() => held.length === 2, 'the second terminal is attached');
  b.write(' t2-3');
  await turns();
  assert.deepEqual(w.typedOn(1), [[6, 't1-1 '], [6, 't1-2']]);
  held[1]();
  await w.reconnected();
  assert.deepEqual(w.typedOn(1), [[6, 't1-1 '], [6, 't1-2'], [7, 't2-1 '], [7, 't2-2'], [7, ' t2-3']]);
  w.engine.close();
});

test('what is typed while the new connection is made goes out as it always did, and not again later', async (t) => {
  const hellos = [];
  const w = await reconnectingEngine(t, [{}, { firstChannel: 9, onCall: (msg, { go }) => msg.method === 'hello' && hellos.push(go) > 0 }]);
  const pty = await w.open();
  assert.equal(pty.channel, 5);
  await w.drop();
  await w.fireTimer();
  assert.equal(hellos.length, 1);
  pty.write('early'); // its channel is still the old connection's, and the new one is already the one in use
  hellos[0]();
  await w.reconnected();
  pty.write('late');
  await turns();
  assert.deepEqual(w.typedOn(1), [[5, 'early'], [9, 'late']]);
  w.engine.close();
});

test('output after a reconnection comes once, with the screen that comes with the attach', async (t) => {
  const w = await reconnectingEngine(t, [{}, {
    firstChannel: 8,
    onCall: (msg, { core }) => { if (msg.method === 'terminal.attach') core.firstPaint.set('t1', 'screen '); return false; },
  }]);
  const pty = await w.open();
  w.connections[0].stream('t1', 'before ');
  await soon(() => pty.out.length === 1, 'the output arrives');
  await w.drop();
  await w.fireTimer();
  await w.reconnected();
  w.connections[1].stream('t1', 'after ');
  w.connections[1].stream('t1', 'and more');
  await soon(() => pty.out.length >= 4, 'the output arrives');
  await turns();
  assert.deepEqual(pty.out, ['before ', 'screen ', 'after ', 'and more']);
  // The new connection gets back what was read, on the new channel, and the old one nothing more.
  const credits = n => w.connections[n].frames.filter(f => f.kind === KIND.CREDIT).map(f => [f.channel, f.payload.readUInt32LE(0)]);
  assert.deepEqual([credits(0), credits(1)], [[[5, 7]], [[8, 7], [8, 6], [8, 8]]]);
  w.engine.close();
});

test('a terminal that ended during the drop ends once, and the others go on', async (t) => {
  const w = await reconnectingEngine(t);
  const ptys = [await w.open(), await w.open(), await w.open()];
  await w.drop();
  w.terminals.splice(1, 1);
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(ptys.map(pty => pty.exits), [[], [{ exitCode: 0, signal: undefined }], []]);
  for (const pty of [ptys[0], ptys[2]]) assert.equal(pty.channel, w.connections[1].channelOf(pty.address));
  w.engine.close();
});

test('an attach that fails for another reason is tried again, then the terminal is lost, and the others go on', async (t) => {
  const w = await reconnectingEngine(t, [{}, {
    onCall: (msg, { fail }) => { if (msg.method !== 'terminal.attach' || msg.params.terminal !== 't1') return false; fail('busy', 'try later'); return true; },
  }]);
  const [a, b] = [await w.open(), await w.open()];
  await w.drop();
  await w.fireTimer();
  assert.deepEqual([a.exits, a.channel, b.exits, b.channel], [[], null, [], w.connections[1].channelOf('t2')], 'it waits to try again');
  await w.fireTimer();
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual([a.exits, b.exits], [[{ exitCode: 0, signal: undefined, lost: true }], []]);
  assert.deepEqual([w.delays, w.timers], [[500, 500, 1000], []]);
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach t2', 'attach t1', 'attach t1', 'probe']);
  w.engine.close();
});

test('a second drop while the terminals are attached again goes on with the next try, and nothing is sent twice', async (t) => {
  const held = [];
  const w = await reconnectingEngine(t, [{}, { onCall: msg => msg.method === 'terminal.attach' && msg.params.terminal === 't2' && held.push(msg) > 0 }]);
  const ptys = [await w.open(), await w.open(), await w.open()];
  await w.drop();
  const launched = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'new' } });
  const listed = follow(w.engine.list(), 'the list');
  await w.fireTimer();
  await soon(() => held.length === 1, 'the second terminal is attached');
  await w.drop();
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach t2']);
  assert.deepEqual(w.logged, [], 'it has not reconnected');
  const during = follow(w.engine._call('probe'), 'a request made after the second drop');
  await turns();
  assert.equal(w.connections.length, 2, 'it waits for the new reconnection');
  await w.fireTimer();
  assert.ok((await listed()).value);
  assert.equal((await during()).error, undefined);
  await soon(() => launched.channel !== null, 'the launched terminal is attached');
  assert.deepEqual(w.callsOn(2), ['list', 'attach t1', 'attach t2', 'attach t3', 'list', 'run new', 'probe', 'attach t4']);
  ptys.forEach(pty => assert.equal(pty.channel, w.connections[2].channelOf(pty.address)));
  // A connection that did not last does not start the waits over.
  assert.deepEqual([w.delays, w.timers, w.connections.length], [[500, 1000], [], 3]);
  assert.deepEqual(ptys.flatMap(pty => pty.exits), []);
  w.engine.close();
});

test('a drop after a complete reconnection is followed by another', async (t) => {
  const w = await reconnectingEngine(t);
  const pty = await w.open();
  for (const n of [1, 2]) {
    await w.drop();
    await w.fireTimer();
    await w.reconnected();
    assert.deepEqual(w.callsOn(n), ['list', 'attach t1', 'probe']);
    assert.equal(pty.channel, w.connections[n].channelOf('t1'));
  }
  assert.deepEqual([w.delays, w.timers, w.connections.length], [[500, 500], [], 3]);
  w.engine.close();
});

test('a connection that fails is one failed try: one reconnection goes on, and attaches each terminal once', async (t) => {
  const w = await reconnectingEngine(t, [{}, 'ends', 'throws', 'ends']);
  const ptys = [await w.open(), await w.open()];
  await w.drop();
  for (let i = 0; i < 4; i += 1) await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(w.delays, [500, 1000, 2000, 5000]);
  assert.deepEqual([w.timers, w.connections.length], [[], 5]);
  assert.deepEqual(w.callsOn(4), ['list', 'attach t1', 'attach t2', 'probe']);
  assert.deepEqual(ptys.flatMap(pty => pty.exits), []);
  w.engine.close();
});

test('after six failed tries the terminals end, and nothing is left', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('throws')]);
  const ptys = [await w.open(), await w.open()];
  await w.drop();
  const waiting = follow(w.engine._call('probe'), 'the request');
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual(w.delays, [500, 1000, 2000, 5000, 5000, 10000]);
  assert.deepEqual(ptys.map(pty => pty.exits.length), [1, 1]);
  assert.match((await waiting()).error.message, /connection closed/);
  assert.deepEqual([w.timers, w.connections.length], [[], 7]);
});

test('a terminal picked up during a reconnection is attached once, with its history', async (t) => {
  const w = await reconnectingEngine(t);
  await w.open();
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard' }, pid: 77 });
  await w.drop();
  const adopted = follow(w.engine.adopt(w.terminals[1], { history: 300 }), 'picking up the terminal');
  await w.fireTimer();
  const { value: pty } = await adopted();
  assert.deepEqual(w.callsOn(1), ['list', 'attach t1', 'attach kept']);
  assert.deepEqual(w.connections[1].calls.at(-1).params, { terminal: 'kept', cols: 120, rows: 30, history: 300, resumed: false });
  assert.equal(pty.channel, w.connections[1].channelOf('kept'));
  // From then on it is attached again like the others.
  await w.drop();
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(w.callsOn(2), ['list', 'attach t1', 'attach kept', 'probe']);
  w.engine.close();
});

test('closing during a reconnection leaves no connection, request or timer', async (t) => {
  const holdAttach = { onCall: msg => msg.method === 'terminal.attach' };
  // [when, what the second connection does, timers fired before the close, timers right after it]
  const cases = [['before a try', undefined, 0, 1], ['before the hello is answered', 'silent', 1, 1], ['while attaching', holdAttach, 1, 0]];
  for (const [when, plan, fired, left] of cases) {
    await t.test(when, async (st) => {
      const w = await reconnectingEngine(st, [{}, plan]);
      const ptys = [await w.open(), await w.open()];
      await w.drop();
      const waiting = follow(w.engine._call('probe'), 'the request');
      for (let i = 0; i < fired; i += 1) await w.fireTimer();
      const before = w.connections.length;
      w.engine.close();
      await turns();
      // The wait for the next try is not cut short, as it never was: it ends by itself, and does nothing.
      assert.equal(w.timers.length, left);
      if (left) await w.fireTimer();
      assert.match((await waiting()).error.message, /connection closed/);
      assert.deepEqual([w.timers, w.connections.length], [[], before]);
      assert.equal(w.connections.at(-1).killed, true);
      assert.deepEqual(w.logged, []);
      assert.deepEqual(ptys.flatMap(pty => pty.exits), [], 'the programs keep running');
    });
  }
});

test('isConnected: a request made now would be sent without waiting for a reconnection', async (t) => {
  const held = [];
  const holdAttach = { onCall: (msg, { go }) => msg.method === 'terminal.attach' && held.push(go) > 0 };
  const w = await reconnectingEngine(t, [{}, 'ends', 'throws', 'silent', holdAttach, holdAttach]);
  const connected = () => w.engine.isConnected();
  assert.equal(connected(), true);
  await w.open();
  assert.equal(connected(), true);

  await w.drop();
  assert.equal(connected(), false, 'after a drop');
  await w.fireTimer();
  assert.equal(connected(), false, 'after a connection that ended');
  await w.fireTimer();
  assert.equal(connected(), false, 'after one that could not be made');
  await w.fireTimer();
  assert.equal(connected(), false, 'while the hello is not answered');
  w.connections.at(-1).drop();
  await turns();
  await w.fireTimer();
  await soon(() => held.length === 1, 'the terminal is attached');
  assert.equal(connected(), false, 'connected, but still attaching the terminal');
  await w.drop();
  assert.equal(connected(), false, 'after a second drop');
  await w.fireTimer();
  await soon(() => held.length === 2, 'the terminal is attached');
  assert.equal(connected(), false);
  held[1]();
  await w.reconnected();
  assert.equal(connected(), true, 'once it is over');

  w.engine.close();
  assert.equal(connected(), false, 'closed');
});

test('isConnected: no, once every try has failed', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('ends')]);
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual([w.timers, w.engine.isConnected()], [[], false]);
});

// --- An end that may not be one ---
//
// When a connection is lost, a terminal ends for Axiboard while its program
// may go on in herdr-core, and be picked up at the next start. Its exit says
// so (`lost`), because what that program uses must stay.

test('when every try has failed, the programs may still be running', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(12).fill('throws')]);
  const ptys = [await w.open(), await w.open()];
  await w.drop();
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual(ptys.map(pty => pty.exits), Array(2).fill([{ exitCode: 0, signal: undefined, lost: true }]));
  // One started now makes new tries, and its start fails when they do.
  const late = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  late.onExit(info => exits.push(info));
  await soon(() => w.timers.length === 1, 'new tries begin');
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  await soon(() => exits.length === 1, 'the start fails');
  assert.deepEqual(exits, [{ exitCode: 1, signal: undefined }]);
});

test('a start that fails says whether its program may be running', async (t) => {
  const failRun = { onCall: (msg, { fail }) => { if (msg.method !== 'terminal.run') return false; fail('spawn_failed', 'no such shell'); return true; } };
  const failAttach = kind => ({ onCall: (msg, { fail }) => { if (msg.method !== 'terminal.attach') return false; fail(kind, 'cannot attach'); return true; } });
  const hold = method => ({ onCall: msg => msg.method === method });
  // [what happens, the core, how it ends, whether the program may be running]
  const cases = [
    ['the core refuses to start it', failRun, null, false],
    ['it ended before it could be attached', failAttach('not_found'), null, false],
    ['it runs, and cannot be attached', failAttach('busy'), null, true],
    ['the connection drops before the answer', hold('terminal.run'), 'drop', true],
    ['the connection drops while it is attached', hold('terminal.attach'), 'drop', true],
    ['the app closes before the answer', hold('terminal.run'), 'close', true],
    ['the app closes before it is sent', {}, 'close at once', false],
  ];
  for (const [what, plan, end, lost] of cases) {
    await t.test(what, async (st) => {
      const w = await reconnectingEngine(st, [plan]);
      const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
      const exits = [];
      pty.onExit(info => exits.push(info));
      if (end === 'close at once') w.engine.close();
      await turns();
      if (end === 'drop') await w.drop();
      if (end === 'close') w.engine.close();
      await soon(() => exits.length === 1, 'the start fails');
      assert.deepEqual(exits, [{ exitCode: 1, signal: undefined, ...(lost && { lost: true }) }]);
      w.engine.close();
      for (const fire of w.timers.splice(0)) fire();
      await turns();
    });
  }
});

test("the token of Axiboard's tools is not in the error of a start, nor in the log", async () => {
  const token = 'Ab-_'.repeat(10) + 'xyz';
  const random = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  // [its environment, what is shown of it]
  const cases = [
    [{ AXIBOARD_MCP_TOKEN: token }, '"AXIBOARD_MCP_TOKEN":"[token]"'],
    [{ [random]: token }, '"AXIBOARD_MCP_TOKEN_[name]":"[token]"'],
    [{ [random.toLowerCase()]: token }, '"axiboard_mcp_token_[name]":"[token]"'],
    [{ [random]: token, AXIBOARD_MCP_TOKEN: 'short', Axiboard_Mcp_Token_2: 'shorter' },
      '"AXIBOARD_MCP_TOKEN_[name]":"[token]","AXIBOARD_MCP_TOKEN":"[token]","Axiboard_Mcp_Token_2":"[token]"'],
    [{ OTHER: 'value' }, '"OTHER":"value"'],
  ];
  for (const [env, expected] of cases) {
    // As if the core quoted the whole request.
    const core = fakeCore({
      onCall: (msg, { fail }) => { if (msg.method !== 'terminal.run') return false; fail('invalid', `bad request: ${JSON.stringify(msg.params)}`); return true; },
    });
    const logged = [];
    const engine = await createHcEngine({ connect: core.connect, log: { ...quiet, error: (...args) => logged.push(...args) } });
    await engine.list();
    const pty = engine.spawn('/bin/sh', [], { cwd: '/', env });
    const out = [];
    const exits = [];
    pty.onData(text => out.push(text));
    pty.onExit(info => exits.push(info));
    await until(() => exits.length === 1);
    const shown = out.join('') + logged.map(entry => `${entry} ${entry?.stack} ${JSON.stringify(entry)}`).join('');
    assert.match(out.join(''), /could not start this terminal in herdr-core: bad request/);
    assert.ok(logged.length > 0);
    assert.equal(shown.includes(token) || shown.includes('0f0f'), false);
    assert.equal(out.join('').includes(expected), true, 'the rest is as it was');
    assert.equal(core.calls.find(call => call.method === 'terminal.run').params.env, core.calls.at(-1).params.env);
    engine.close();
  }
});

test('the list for picking up sessions is the live terminals; what may be running is everything not known to have ended', async () => {
  const answers = [];
  const core = fakeCore({
    onCall(msg, { fail }) {
      if (msg.method !== 'terminal.list') return false;
      const answer = answers.shift();
      if (answer === 'fails') fail('broken', 'no list');
      else core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: answer }))));
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  assert.equal(engine.mayBeRunning(), null, 'nothing was listed yet');

  const records = [
    { address: 't1', state: 'live' }, { address: 't2', state: 'live', reason: 'killed' }, { address: 't3' }, { address: 't4', state: 'starting' },
    { address: 't5', state: 'finished' }, { address: 't6', state: 'finished', reason: 'killed' }, { address: 't7', state: 'finished', reason: 'other' },
  ];
  const list = async (answer) => { answers.push(answer); return engine.list(); };
  const addresses = found => found.map(record => record.address);
  assert.deepEqual(addresses(await list({ terminals: records })), ['t1']);
  assert.deepEqual(addresses(engine.mayBeRunning()), ['t1', 't2', 't3', 't4', 't7']);
  assert.deepEqual(engine.mayBeRunning()[1], records[1], 'as they came');

  // Each list counts alone: after one that fails, or is not one, what an earlier one said is not used.
  await assert.rejects(list('fails'), /diagnostic withheld/);
  assert.equal(engine.mayBeRunning(), null);
  assert.deepEqual(await list({ terminals: [] }), []);
  assert.deepEqual(engine.mayBeRunning(), []);
  for (const answer of [{}, { terminals: null }]) {
    assert.deepEqual(await list(answer), []);
    assert.equal(engine.mayBeRunning(), null, JSON.stringify(answer));
  }
  for (const answer of [null, { terminals: {} }]) {
    await assert.rejects(list(answer), TypeError);
    assert.equal(engine.mayBeRunning(), null, JSON.stringify(answer));
  }
  engine.close();
});

const needsShell = { skip: process.platform === 'win32' && 'it needs /bin/sh' };
test('no hash of a token is in an error of herdr-core, nor in what it writes to its error output', needsShell, async (t) => {
  holdReconnects(t);
  const hash = 'a1b2'.repeat(16);
  const other = 'c3d4'.repeat(16).toUpperCase();
  const clean = 'not a hash: ' + 'a1b2'.repeat(15) + 'a1b';
  const core = fakeCore({
    onCall(msg) {
      if (msg.method !== 'terminal.list' || !core.calls.some(call => call.method === 'terminal.list' && call.id !== msg.id)) return false;
      const error = { code: -32000, message: `refused ${hash}, ${hash} and ${clean}`, data: { kind: 'broken', list: [{ tokenHash: other }, 7, null] } };
      core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error }))));
      return true;
    },
  });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  await engine.list(); // establish that every terminal is known
  const error = await engine.list().then(() => null, err => err);
  assert.equal(error.message, `refused [hash], [hash] and ${clean}`);
  assert.deepEqual([error.kind, error.data], ['broken', { kind: 'broken', list: [{ tokenHash: '[hash]' }, 7, null] }]);
  engine.close();

  // The real connection, to a program that writes something and ends.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hc-stderr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const binary = path.join(dir, 'says-something');
  const token = `${'Zx-_'.repeat(10)}abc`;
  const variable = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  fs.writeFileSync(binary, `#!/bin/sh\nprintf '%s' 'labels: ${hash} ${other} ${variable}=${token.slice(0, 15)}' >&2\nsleep 0.1\nprintf '%s' '${token.slice(15)}' >&2\nsleep 0.1\n`, { mode: 0o755 });
  const warned = [];
  const started = createHcEngine({ binary, env: { PATH: '/usr/bin:/bin' }, log: { ...quiet, warn: text => warned.push(text) } });
  await assert.rejects(Promise.race([
    started, new Promise((_resolve, reject) => { setTimeout(() => reject(new Error('not in time')), 30000).unref(); }),
  ]), /connection closed/);
  assert.ok(warned.includes('[hc] herdr-core diagnostic withheld'), warned.join(' | '));
  for (const secret of [hash, other, token, variable]) assert.equal(warned.join().includes(secret), false);
});

// --- Answers with unusual text ---
//
// Whatever an answer holds, its call ends, and nothing else does: a call that
// waits forever at the start would keep every session from opening.

const HASH = 'a1b2'.repeat(16);

/**
 * An engine whose calls named 'odd…' get the next of `answers`, as it is: the
 * text of a message, made from the call's id. `ask` follows such a call.
 */
async function engineWithAnswers(t, ...answers) {
  const asked = [];
  const core = fakeCore({
    onCall(msg) {
      if (!msg.method.startsWith('odd')) return false;
      asked.push(msg.id);
      const answer = answers.shift();
      if (answer) core.raw(answer(msg.id));
      return true;
    },
  });
  core.raw = text => core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(text)));
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  await engine.list();
  return { engine, core, asked, ask: (what = 'odd') => follow(engine._call(what), what) };
}

/** A message with an error, written by JSON.stringify: lone surrogates and control characters are escapes in it. */
const errorAnswer = error => id => JSON.stringify({ jsonrpc: '2.0', id, error });

test('what is hidden in an error never breaks the text around it', async (t) => {
  const before = {
    'an escape character': '\u001b', 'a NUL': '\0', 'a backspace': '\b', 'a form feed': '\f',
    'the first half of a pair': '\ud83d', 'the second half of a pair': '\udfff', 'a delete character': '\x7f', 'a backslash': '\\',
  };
  for (const [what, char] of Object.entries(before)) {
    await t.test(what, async (st) => {
      // Long enough to become a hash only together with the end of the escape.
      const almost = `${char}${HASH.slice(0, 60)} ${char}${HASH.slice(0, 63)}`;
      const { engine, ask } = await engineWithAnswers(st, errorAnswer({
        code: -32000,
        message: `refused ${char}${HASH}, ${HASH.toUpperCase()}${char} and ${almost}`,
        data: { kind: `${char}${HASH}`, [`${char}${HASH}`]: [[{ deep: { [HASH]: `${char}${HASH}` } }], almost], [char]: null },
      }));
      const { error } = await ask()();
      assert.equal(error.message, `refused ${char}[hash], [hash]${char} and ${almost}`);
      assert.equal(error.kind, `${char}[hash]`);
      assert.deepEqual(error.data, {
        kind: `${char}[hash]`, [`${char}[hash]`]: [[{ deep: { '[hash]': `${char}[hash]` } }], almost], [char]: null,
      });
      assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
    });
  }
});

test('an error keeps its shape, and one that is not an object is an error too', async (t) => {
  const odd = '{"message":"m","data":{"__proto__":{"a":["' + HASH + '"]},"' + HASH + '":1,"n":[1.5,true,null,""]}}';
  const { ask } = await engineWithAnswers(
    t,
    id => `{"id":${id},"error":${odd}}`,
    errorAnswer(`refused ${HASH}`), errorAnswer([HASH]), errorAnswer(7), errorAnswer({ message: '' }),
    errorAnswer({ message: { text: HASH } }), errorAnswer({ message: 'm', data: HASH }),
  );
  const { error } = await ask()();
  assert.equal(JSON.stringify(error.data), '{"__proto__":{"a":["[hash]"]},"[hash]":1,"n":[1.5,true,null,""]}');
  assert.equal(Object.getPrototypeOf(error.data), Object.prototype);
  for (const [message, data] of [['hc error'], ['hc error'], ['hc error'], ['hc error'], ['[object Object]'], ['m', '[hash]']]) {
    const { error: plain } = await ask()();
    assert.deepEqual([plain.message, plain.kind, plain.data], [message, undefined, data]);
  }
});

test('an error that cannot be cleaned ends its call without anything from it', async (t) => {
  const depth = 200_000;
  const { engine, ask } = await engineWithAnswers(
    t,
    id => `{"id":${id},"error":{"message":"secret ${HASH}","data":${'['.repeat(depth)}"${HASH}"${']'.repeat(depth)}}}`,
    id => `{"id":${id},"error":{"message":{"toString":"secret","valueOf":"${HASH}"},"data":{"kind":"secret"}}}`,
  );
  for (let i = 0; i < 2; i += 1) {
    const { error } = await ask()();
    assert.equal(error.message, "herdr-core's error could not be read");
    assert.deepEqual({ ...error }, {}, 'it has nothing else');
    assert.equal(error.cause, undefined);
    assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
  }
});

test('an answer that cannot be parsed ends its own call, says nothing of itself, and the others go on', async (t) => {
  const answers = {
    'a broken escape': id => `{"jsonrpc":"2.0","id":${id},"error":{"message":"secret \\u[hash]"}}`,
    'its id last, after others': id => `{"result":{"id":1,"list":[{"id":2}],"text":"\\"id\\":3, \\\\"},"note":"id","odd":\\x,"id" : ${id} }`,
    'cut short': id => `{"id":${id},"result":{"secret":"not the e`,
    'a raw control character': id => `{"id":${id},"result":"secret \n"}`,
    'something after its end': id => `{"id":${id},"result":"secret"} secret`,
    'something before its start': id => `secret {"id":${id},"result":"secret"}`,
    'cut in its id': id => `{"result":"secret","id":${id}`,
    'no id': () => '{"result": secret}',
    'not a message at all': () => 'secret',
    'nothing': () => '',
    'a null': () => 'null',
    'a text': () => '"secret"',
    'a list': id => `[{"id":${id},"result":"secret"}]`,
  };
  for (const [what, answer] of Object.entries(answers)) {
    await t.test(what, async (st) => {
      const { engine, core, asked, ask } = await engineWithAnswers(st, null, answer, null);
      const [first, second, third] = [ask('odd 1'), ask('odd 2'), ask('odd 3')];
      await soon(() => asked.length === 3, 'the calls are sent');
      core.raw(JSON.stringify({ id: asked[2], result: { list: [HASH] } }));
      assert.deepEqual((await third()).value, { list: [HASH] }, 'a result is as it came');
      core.raw(JSON.stringify({ id: asked[0], result: null }));
      assert.equal((await first()).value, null);
      const { error } = await second();
      assert.equal(error.message, "herdr-core's answer could not be read");
      // It may have been a success: the core may have done what was asked.
      assert.deepEqual({ ...error }, { sent: true });
      assert.equal(error.cause, undefined);
      assert.deepEqual((await follow(engine._call('probe'), 'a later call')()).value, {});
      assert.equal(engine.isConnected(), true);
    });
  }
});

test('an answer that does not say whose it is never ends a call made after it, or one with an answer of its own', async (t) => {
  const { core, asked, ask } = await engineWithAnswers(t);
  core.raw('unreadable, and nobody waits');
  const early = [ask('odd 1'), ask('odd 2'), ask('odd 3')];
  await soon(() => asked.length === 3, 'the calls are sent');
  core.raw('unreadable');
  core.raw('unreadable too');
  await turns();
  const late = ask('odd 4');
  await soon(() => asked.length === 4, 'the last call is sent');
  core.raw(JSON.stringify({ id: asked[1], result: 'mine' }));
  assert.equal((await early[1]()).value, 'mine');
  for (const n of [0, 2]) assert.match((await early[n]()).error.message, /could not be read/);
  // Answers of calls that are over change nothing.
  for (const id of asked.slice(0, 3)) core.raw(JSON.stringify({ id, error: { message: 'too late' } }));
  core.raw(`{"id":${asked[0]},"result":broken}`);
  core.raw('{"jsonrpc":"2.0","method":"event","params":{broken}}'); // it is not an answer
  await turns();
  core.raw(JSON.stringify({ id: asked[3], result: 'last' }));
  assert.equal((await late()).value, 'last');
});

test('a start whose answer cannot be read may have started the program', async (t) => {
  for (const [answer, lost] of [[id => `{"id":${id},"result":{"address":`, true], [errorAnswer({ message: `\u001b${HASH}` }), false]]) {
    const core = fakeCore({
      onCall(msg) {
        if (msg.method !== 'terminal.run') return false;
        core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(answer(msg.id))));
        return true;
      },
    });
    const engine = await createHcEngine({ connect: core.connect, log: quiet });
    t.after(() => engine.close());
    const pty = engine.spawn('/bin/sh', [], { cwd: '/' });
    const exits = [];
    pty.onExit(info => exits.push(info));
    await soon(() => exits.length === 1, 'the start fails');
    assert.deepEqual(exits, [{ exitCode: 1, signal: undefined, ...(lost && { lost: true }) }]);
  }
});

test('cold diagnostics keep only the terminal classification used for recovery', async (t) => {
  let kind = 'not_found';
  const core = fakeCore({ onCall(msg, { fail }) {
    if (msg.method !== 'terminal.list') return false;
    fail(kind, 'private diagnostic text');
    return true;
  } });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  for (const expected of ['not_found', undefined]) {
    await assert.rejects(engine.list(), err => {
      assert.equal(err.message, 'herdr-core diagnostic withheld');
      assert.equal(err.kind, expected);
      assert.equal(err.data, undefined);
      return true;
    });
    kind = 'unrecognized private value';
  }
});

test('the first answer, a plain line, ends its call too', async () => {
  const answers = [
    ['herdr-core diagnostic withheld', id => JSON.stringify({ id, error: { message: `\u001b${HASH}` } })],
    ["herdr-core's answer could not be read", id => `{"id":${id},"result":{"framed":true,`],
    ['herdr-core diagnostic withheld', id => `{"id":${id},"error":{"message":{"toString":1,"valueOf":1}}}`],
  ];
  for (const [message, answer] of answers) {
    const core = fakeCore({ onCall: msg => core.toEngine.write(`${answer(msg.id)}\n`) || true });
    const { error } = await follow(createHcEngine({ connect: core.connect, log: quiet }), 'the connection')();
    assert.equal(error.message, message);
  }
});

test('plain lines that are not messages are left out, and end nothing', async () => {
  const core = fakeCore({
    onCall(msg) {
      if (msg.method === 'hello') core.toEngine.write('\nstarting\nnull\n7\n[]\n"id"\n');
      return false;
    },
  });
  const { value: engine } = await follow(createHcEngine({ connect: core.connect, log: quiet }), 'the connection')();
  assert.equal(engine.version, '0.1.21');
  engine.close();
});

// --- Tokens, in any error ---

test('the tokens of the started sessions are in no later error, however herdr-core writes them', async (t) => {
  // Its end, next to a hash, could be a part of it: tokens are removed first.
  const token = `${'Zx-_'.repeat(10)}abc`;
  const name = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  const { engine, core, asked, ask } = await engineWithAnswers(t);
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', env: { [name]: token } });
  await soon(() => pty.channel !== null, 'it starts');
  const answer = async (error) => {
    const answered = ask();
    await soon(() => asked.length > 0, 'the call is sent');
    core.raw(JSON.stringify({ id: asked.shift(), error }));
    return (await answered()).error;
  };
  for (const char of ['', '\u001b', '\0', '\b', '\f', '\ud83d']) {
    const text = `${char}${token}${HASH} x${token}y ${HASH}${token} ${name}`;
    const shown = `${char}[token][hash] x[token]y [hash][token] AXIBOARD_MCP_TOKEN_[name]`;
    const error = await answer({ message: text, data: { kind: text, [text]: [{ [name]: token }] } });
    assert.equal(error.message, shown);
    assert.equal(error.kind, shown);
    assert.deepEqual(error.data, { kind: shown, [shown]: [{ 'AXIBOARD_MCP_TOKEN_[name]': '[token]' }] });
  }
  // Also once its program has ended, and when its value is all there is.
  pty.kill();
  await turns();
  assert.equal((await answer({ message: token })).message, '[token]');
});

test('a start that fails shows no token, whatever kind of error it is', async () => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const env = { [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: token };
  for (const method of ['terminal.run', 'terminal.attach']) {
    for (const said of [`${token}${HASH}`, `\u001b${HASH}${token}`]) {
      const core = fakeCore({
        onCall(msg) {
          if (msg.method !== method) return false;
          const error = { message: `refused ${said} ${JSON.stringify(env)}`, data: { kind: said, env } };
          core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ id: msg.id, error }))));
          return true;
        },
      });
      const logged = [];
      const engine = await createHcEngine({ connect: core.connect, log: { ...quiet, error: (...args) => logged.push(...args) } });
      await engine.list();
      const pty = engine.spawn('/bin/sh', [], { cwd: '/', env });
      const out = [];
      const exits = [];
      pty.onData(text => out.push(text));
      pty.onExit(info => exits.push(info));
      await soon(() => exits.length === 1, 'the start fails');
      engine.close();
      const shown = inspect([out, logged], { depth: null, showHidden: true });
      assert.match(out.join(''), /refused/);
      assert.ok(logged.length > 0);
      for (const secret of [token, token.slice(0, 40), '0f0f', HASH]) assert.equal(shown.includes(secret), false, `${method}: ${secret}`);
    }
  }
});

test('a retained terminal seen only in the subscription keeps diagnostics private', async (t) => {
  const core = fakeCore({ onCall(msg, { core, fail }) {
    if (msg.method === 'events.subscribe') {
      const result = { terminals: [{ address: 'ended-before-list' }], channel: 1 };
      core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ id: msg.id, result }))));
      return true;
    }
    if (msg.method !== 'probe') return false;
    fail('internal', 'private diagnostic text');
    return true;
  } });
  const engine = await createHcEngine({ connect: core.connect, log: quiet });
  t.after(() => engine.close());
  assert.deepEqual(await engine.list(), []);
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
});

test('each connection inventories its own terminals before revealing diagnostic details', async (t) => {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', fn => { timers.push(fn); return fn; });
  const unknown = [{ address: 'kept', labels: { app: 'axiboard' }, state: 'live' }];
  const onCall = (msg, { fail }) => {
    if (msg.method !== 'probe') return false;
    fail('internal', 'private details');
    return true;
  };
  const cores = [fakeCore({ terminals: unknown, onCall }), fakeCore({ onCall }), fakeCore({ terminals: unknown, onCall })];
  const connections = [];
  const logs = [];
  const engine = await createHcEngine({
    connect() {
      const conn = { ...cores[connections.length].connect(), stderr: new PassThrough() };
      connections.push(conn);
      return conn;
    },
    log: { ...quiet, warn: line => logs.push(line) },
  });
  t.after(() => engine.close());
  const nextConnection = async () => {
    connections.at(-1).output.end();
    await soon(() => timers.length, 'a reconnect is scheduled');
    timers.shift()();
    await soon(() => engine.isConnected(), 'reconnected');
  };
  await engine.list();
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
  await nextConnection();
  await assert.rejects(engine._call('probe'), /private details/);
  connections[0].stderr.end('old diagnostic');
  connections[1].stderr.write('current diagnostic\n');
  await turns();
  assert.ok(logs.includes('[hc] herdr-core diagnostic withheld'));
  assert.ok(!logs.join(' ').includes('old diagnostic'));
  assert.ok(logs.includes('[hc] current diagnostic'));
  await nextConnection();
  await assert.rejects(engine._call('probe'), /diagnostic withheld/);
});

/** A terminal started by the engine, then a reconnect to a core that kept it: what does the next error show? */
async function errorAfterReconnect(t, { spawnOptions, change = () => {} }) {
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', fn => { timers.push(fn); return fn; });
  const onCall = (msg, { fail }) => {
    if (msg.method !== 'probe') return false;
    fail('internal', 'private details');
    return true;
  };
  const terminals = [];
  const cores = [fakeCore({ terminals, onCall }), fakeCore({ terminals, onCall })];
  const connections = [];
  const engine = await createHcEngine({
    connect() {
      const conn = cores[connections.length].connect();
      connections.push(conn);
      return conn;
    },
    log: quiet,
  });
  t.after(() => engine.close());
  await engine.list();
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', ...spawnOptions });
  await soon(() => pty.channel !== null, 'it starts');
  change(terminals);
  connections.at(-1).output.end();
  await soon(() => timers.length, 'a reconnect is scheduled');
  timers.shift()();
  await soon(() => engine.isConnected(), 'reconnected');
  return engine._call('probe');
}

test('after a reconnect, a terminal this engine started without a token is known, so an error is readable', async (t) => {
  await assert.rejects(errorAfterReconnect(t, { spawnOptions: {} }), /private details/);
});

test('after a reconnect, a terminal whose token hash is not the one stored stays unknown, and an error is withheld', async (t) => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const spawnOptions = { env: { [`AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`]: token }, labels: { tokenHash: HASH } };
  await assert.rejects(errorAfterReconnect(t, {
    spawnOptions, change: (terminals) => { terminals[0].labels.tokenHash = 'c3d4'.repeat(16); },
  }), /diagnostic withheld/);
});

test('a reconnection that fails logs no token', async (t) => {
  const token = `${'Zx-_'.repeat(10)}abc`;
  const name = `AXIBOARD_MCP_TOKEN_${'0f'.repeat(16)}`;
  const refuse = { onCall: (msg, { fail }) => { if (msg.method !== 'events.subscribe') return false; fail('broken', `${name} is ${token}${HASH}`); return true; } };
  const cores = [fakeCore(), fakeCore(refuse), fakeCore()];
  const connections = [];
  const timers = [];
  t.mock.method(globalThis, 'setTimeout', (fn) => { timers.push(fn); return fn; });
  const warned = [];
  const engine = await createHcEngine({
    connect: () => { const stdio = cores[connections.length].connect(); connections.push(stdio); return stdio; },
    log: { ...quiet, warn: text => warned.push(text) },
  });
  await engine.list();
  const pty = engine.spawn('/bin/sh', [], { cwd: '/', env: { [name]: token } });
  await soon(() => pty.channel !== null, 'it starts');
  connections[0].output.end();
  await soon(() => timers.length === 1, 'a reconnection begins');
  timers.shift()();
  await soon(() => warned.some(text => text.includes('reconnect failed')), 'it fails');
  engine.close();
  for (const fire of timers.splice(0)) fire();
  await turns();
  assert.ok(warned.includes('[hc] reconnect failed: herdr-core diagnostic withheld'), warned.join(' | '));
});
