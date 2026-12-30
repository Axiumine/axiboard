// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hc-engine.ts: a connection to herdr-core that drops, and the reconnections.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { KIND } = require(srcPaths.file('hc-engine'));

const { turns, soon, follow, reconnectingEngine } = require('../testing/hc-fake-core');

test('requests made during a reconnection are sent once, in order, after the terminals are attached again', async (t) => {
  const held = [];
  const w = await reconnectingEngine(t, [{}, { onCall: (msg, { go }) => !!msg.params?.resumed && held.push(go) > 0 }]);
  const a = await w.open();
  const b = await w.open();
  await w.drop();
  a.relabel({ sid: 'real' });
  void b.kill();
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
  // In the order they were made. A launch takes one more step before it asks, so the list comes first. The terminal
  // that was ended is taken away once its end is heard, wherever among them that falls.
  await soon(() => w.callsOn(1).includes('rm t2'), 'the ended terminal is taken away');
  assert.deepEqual(
    w.callsOn(1).filter((call) => call !== 'rm t2'),
    ['list', 'attach t1', 'attach t2', 'label t1', 'kill t2', 'list', 'run new', 'label t1', 'attach t3'],
  );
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
  for (const pty of [a, b]) {
    pty.write(`${pty.address}-1 `);
    pty.write(`${pty.address}-2`);
  }
  await turns();
  assert.deepEqual(w.typedOn(1), [], 'never on a channel number of the old connection');
  held[0]();
  await soon(() => held.length === 2, 'the second terminal is attached');
  b.write(' t2-3');
  await turns();
  assert.deepEqual(w.typedOn(1), [
    [6, 't1-1 '],
    [6, 't1-2'],
  ]);
  held[1]();
  await w.reconnected();
  assert.deepEqual(w.typedOn(1), [
    [6, 't1-1 '],
    [6, 't1-2'],
    [7, 't2-1 '],
    [7, 't2-2'],
    [7, ' t2-3'],
  ]);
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
  assert.deepEqual(w.typedOn(1), [
    [5, 'early'],
    [9, 'late'],
  ]);
  w.engine.close();
});

test('output after a reconnection comes once, with the screen that comes with the attach', async (t) => {
  const w = await reconnectingEngine(t, [
    {},
    {
      firstChannel: 8,
      onCall: (msg, { core }) => {
        if (msg.method === 'terminal.attach') core.firstPaint.set('t1', 'screen ');
        return false;
      },
    },
  ]);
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
  const credits = (n) => w.connections[n].frames.filter((f) => f.kind === KIND.CREDIT).map((f) => [f.channel, f.payload.readUInt32LE(0)]);
  assert.deepEqual(
    [credits(0), credits(1)],
    [
      [[5, 7]],
      [
        [8, 7],
        [8, 6],
        [8, 8],
      ],
    ],
  );
  w.engine.close();
});

test('a terminal that ended during the drop ends once, and the others go on', async (t) => {
  const w = await reconnectingEngine(t);
  const ptys = [await w.open(), await w.open(), await w.open()];
  await w.drop();
  w.terminals.splice(1, 1);
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(
    ptys.map((pty) => pty.exits),
    [[], [{ exitCode: 0, signal: undefined }], []],
  );
  for (const pty of [ptys[0], ptys[2]]) assert.equal(pty.channel, w.connections[1].channelOf(pty.address));
  w.engine.close();
});

test('an attach that fails for another reason is tried again, then the terminal is lost, and the others go on', async (t) => {
  const w = await reconnectingEngine(t, [
    {},
    {
      onCall: (msg, { fail }) => {
        if (msg.method !== 'terminal.attach' || msg.params.terminal !== 't1') return false;
        fail('busy', 'try later');
        return true;
      },
    },
  ]);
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
  const w = await reconnectingEngine(t, [{}, { onCall: (msg) => msg.method === 'terminal.attach' && msg.params.terminal === 't2' && held.push(msg) > 0 }]);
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
  ptys.forEach((pty) => assert.equal(pty.channel, w.connections[2].channelOf(pty.address)));
  // A connection that did not last does not start the waits over.
  assert.deepEqual([w.delays, w.timers, w.connections.length], [[500, 1000], [], 3]);
  assert.deepEqual(
    ptys.flatMap((pty) => pty.exits),
    [],
  );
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
  assert.deepEqual(
    ptys.flatMap((pty) => pty.exits),
    [],
  );
  w.engine.close();
});

test('after six failed tries the terminals end, and nothing is left', async (t) => {
  const w = await reconnectingEngine(t, [{}, ...Array(6).fill('throws')]);
  const ptys = [await w.open(), await w.open()];
  await w.drop();
  const waiting = follow(w.engine._call('probe'), 'the request');
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  assert.deepEqual(w.delays, [500, 1000, 2000, 5000, 5000, 10000]);
  assert.deepEqual(
    ptys.map((pty) => pty.exits.length),
    [1, 1],
  );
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
  const holdAttach = { onCall: (msg) => msg.method === 'terminal.attach' };
  // [when, what the second connection does, timers fired before the close, timers right after it]
  const cases = [
    ['before a try', undefined, 0, 1],
    ['before the hello is answered', 'silent', 1, 1],
    ['while attaching', holdAttach, 1, 0],
  ];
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
      assert.deepEqual(
        ptys.flatMap((pty) => pty.exits),
        [],
        'the programs keep running',
      );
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
  assert.deepEqual(
    ptys.map((pty) => pty.exits),
    Array(2).fill([{ exitCode: 0, signal: undefined, lost: true }]),
  );
  // One started now makes new tries, and its start fails when they do.
  const late = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  const exits = [];
  late.onExit((info) => exits.push(info));
  await soon(() => w.timers.length === 1, 'new tries begin');
  for (let i = 0; i < 6; i += 1) await w.fireTimer();
  await soon(() => exits.length === 1, 'the start fails');
  assert.deepEqual(exits, [{ exitCode: 1, signal: undefined }]);
});
