// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/hc-start.ts, through the engine and a fake herdr-core: a start that a drop or a time-out cut is not ended
// at once, as if its program were surely lost. A run carries a label of its own, and the core's list is searched for it
// once the connection is back; a terminal whose first attach was cut is attached again by the reconnection.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { soon, turns, reconnectingEngine } = require('../testing/hc-fake-core');

const { frameBytes, KIND } = require(srcPaths.file('hc-engine'));

/** The core starts the program and records it, but its answer never comes (the connection is cut first). */
const ranWithoutAnswer = {
  onCall: (msg, { core }) => {
    if (msg.method !== 'terminal.run') return false;
    core.terminals.push({ address: 'ghost', state: 'live', labels: msg.params.labels, pid: 777, cols: 120, rows: 30 });
    return true;
  },
};
const neverRan = { onCall: (msg) => msg.method === 'terminal.run' };
const attachHeld = { onCall: (msg) => msg.method === 'terminal.attach' };

/** A start, and what comes of it: the exits it reports. */
function start(w, options = {}) {
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'cut' }, ...options });
  pty.exits = [];
  pty.onExit((info) => pty.exits.push(info));
  return pty;
}
const runsSent = (w) => w.connections.flatMap((core) => core.calls).filter((call) => call.method === 'terminal.run');

test('each run carries a label of its own, which its caller cannot choose', async (t) => {
  const w = await reconnectingEngine(t);
  const [a, b] = [start(w), start(w, { labels: { sid: 'other', runId: 'mine' } })];
  await soon(() => a.channel !== null && b.channel !== null, 'both are attached');
  const ids = runsSent(w).map((call) => call.params.labels.runId);
  assert.equal(new Set(ids).size, 2);
  for (const id of ids) assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual([a.labels.runId, b.labels.runId], ids);
  w.engine.close();
});

for (const [how, options] of [
  ['the connection drops', {}],
  ['the core does not answer in time', { timing: { callLimit: 40 } }],
]) {
  test(`a run that was done while ${how} is found when the connection is back: attached, and not started again`, async (t) => {
    const w = await reconnectingEngine(t, [ranWithoutAnswer], options);
    const pty = start(w);
    pty.write('typed at once');
    await soon(() => runsSent(w).length === 1, 'the run is sent');
    if (!options.timing) await w.drop();
    await soon(() => w.timers.length === 1, 'the tries begin');
    assert.deepEqual(pty.exits, [], 'the session is not ended before the core was asked');
    await w.fireTimer();
    await soon(() => pty.channel !== null, 'the terminal that was found is attached');
    assert.deepEqual([pty.address, pty.pid], ['ghost', 777]);
    assert.deepEqual(pty.exits, []);
    assert.deepEqual(w.callsOn(1), ['list', 'list', 'attach ghost']);
    assert.equal(runsSent(w).length, 1, 'no second program');
    assert.equal(w.terminals.length, 1);
    await turns();
    assert.deepEqual(w.typedOn(1), [[pty.channel, 'typed at once']], 'what was typed meanwhile goes to it');
    assert.match(w.warned.join('\n'), /a terminal's start was cut .*looking for it when the connection is back/);
    w.engine.close();
  });
}

test('a run that was closed by the user while it was lost is ended in the core when it is found', async (t) => {
  const w = await reconnectingEngine(t, [ranWithoutAnswer]);
  const pty = start(w);
  await soon(() => runsSent(w).length === 1, 'the run is sent');
  void pty.kill();
  await w.drop();
  await w.fireTimer();
  await soon(() => w.callsOn(1).includes('kill ghost'), 'the core is told to end it');
  await soon(() => pty.channel !== null, 'it is attached, to see its end');
  assert.deepEqual(w.callsOn(1), ['list', 'list', 'kill ghost', 'attach ghost']);
  assert.equal(runsSent(w).length, 1, 'no second program');
  w.engine.close();
});

test('a run that the core never did is not found, and the session ends as lost, as before; the other terminals of the list are not its own', async (t) => {
  const w = await reconnectingEngine(t, [neverRan]);
  w.terminals.push({ address: 'other', state: 'live', labels: { app: 'axiboard', runId: 'of another start' } });
  const pty = start(w);
  await soon(() => runsSent(w).length === 1, 'the run is sent');
  await w.drop();
  await w.fireTimer();
  await soon(() => pty.exits.length === 1, 'the start fails');
  assert.deepEqual(pty.exits, [{ exitCode: 1, signal: undefined, lost: true }]);
  assert.deepEqual(w.callsOn(1), ['list', 'list']);
  assert.equal(pty.address, null);
  w.engine.close();
});

test('a list that holds a terminal with no labels, or no terminals, finds nothing', async (t) => {
  const answers = [{ terminals: [{ address: 'bare', state: 'live' }] }, {}];
  const lists = [];
  const plan = {
    onCall: (msg, { core }) => {
      if (msg.method === 'terminal.run') return true;
      if (msg.method !== 'terminal.list') return false;
      lists.push(msg);
      if (lists.length % 2) return false; // the inventory of a new connection
      const text = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: answers.shift() });
      core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(text)));
      return true;
    },
  };
  const w = await reconnectingEngine(t, [neverRan, plan, plan]);
  const first = start(w);
  await soon(() => runsSent(w).length === 1, 'the run is sent');
  await w.drop();
  await w.fireTimer();
  await soon(() => first.exits.length === 1, 'the first start fails');
  const second = start(w);
  await soon(() => runsSent(w).length === 2, 'the second run is sent');
  await w.drop();
  await w.fireTimer();
  await soon(() => second.exits.length === 1, 'the second start fails');
  assert.deepEqual([first.exits, second.exits], Array(2).fill([{ exitCode: 1, signal: undefined, lost: true }]));
  w.engine.close();
});

test('a core that cannot be asked ends the session as lost, and says why', async (t) => {
  let lists = 0;
  const plan = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.list' || ++lists !== 2) return false;
      fail('internal', 'the list is broken');
      return true;
    },
  };
  const w = await reconnectingEngine(t, [ranWithoutAnswer, plan]);
  const pty = start(w);
  await soon(() => runsSent(w).length === 1, 'the run is sent');
  await w.drop();
  await w.fireTimer();
  await soon(() => pty.exits.length === 1, 'the start fails');
  assert.deepEqual(pty.exits, [{ exitCode: 1, signal: undefined, lost: true }]);
  assert.match(w.warned.join('\n'), /could not look for a terminal that may have been started/);
  w.engine.close();
});

for (const [how, options] of [
  ['the connection drops', {}],
  ['the core does not answer in time', { timing: { callLimit: 40 } }],
]) {
  test(`a first attach that was cut when ${how} is done again by the reconnection, and the session goes on`, async (t) => {
    const w = await reconnectingEngine(t, [attachHeld], options);
    const pty = start(w);
    pty.write('typed meanwhile');
    await soon(() => w.connections[0].calls.some((call) => call.method === 'terminal.attach'), 'the attach is sent');
    if (!options.timing) await w.drop();
    await soon(() => w.timers.length === 1, 'the tries begin');
    assert.deepEqual(pty.exits, [], 'its program is in the core: the session is not ended');
    await w.fireTimer();
    await soon(() => pty.channel !== null, 'it is attached on the new connection');
    assert.deepEqual(pty.exits, []);
    assert.deepEqual(w.callsOn(1), ['list', 'attach t1']);
    assert.equal(w.connections[1].calls.find((call) => call.method === 'terminal.attach').params.resumed, true);
    await turns();
    assert.deepEqual(w.typedOn(1), [[pty.channel, 'typed meanwhile']]);
    assert.match(w.warned.join('\n'), /the attach of t1 was cut: it is attached again after the reconnection/);
    w.engine.close();
  });
}

test('a first attach that is cut because the app closes is the end of the session, as before', async (t) => {
  const w = await reconnectingEngine(t, [attachHeld]);
  const pty = start(w);
  await soon(() => w.connections[0].calls.some((call) => call.method === 'terminal.attach'), 'the attach is sent');
  w.engine.close();
  await soon(() => pty.exits.length === 1, 'the start fails');
  assert.deepEqual(pty.exits, [{ exitCode: 1, signal: undefined, lost: true }]);
});
