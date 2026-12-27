// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A terminal of hc-engine.ts (HcPty) and the engine's pick-up of one: listeners that throw, what is typed before the
// terminal is attached, an end that comes before anyone listens, and an attach that fails.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { turns, soon, follow, reconnectingEngine, quiet } = require('../testing/hc-fake-core');

const { HcPty, frameBytes, KIND } = require(srcPaths.file('hc-engine'));

const EVENTS = 1;
/** An engine whose errors are kept. */
async function engineWithErrors(t, plans = []) {
  const errors = [];
  const warnings = [];
  const w = await reconnectingEngine(t, plans, { log: { ...quiet, error: (...args) => errors.push(args.map(String).join(' ')), warn: (text) => warnings.push(text) } });
  return Object.assign(w, { errors, warnings });
}
/** A terminal started and attached, which the core can stream to. */
async function openTerminal(w) {
  const pty = await w.open();
  return Object.assign(pty, { stream: (text) => w.connections[0].stream(pty.address, text) });
}
const eventLine = (type, terminal, data) => frameBytes(EVENTS, KIND.DATA, Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type, terminal, data } })}\n`));

test('a data listener that throws is logged, and the listeners after it still get the output', async (t) => {
  const w = await engineWithErrors(t);
  const pty = await openTerminal(w);
  const heard = [];
  pty.onData((text) => heard.push(['first', text]));
  pty.onData(() => {
    throw new Error('listener broke');
  });
  pty.onData((text) => heard.push(['third', text]));
  pty.stream('one');
  await soon(() => heard.length === 2, 'the output arrives');
  pty.stream('two');
  await soon(() => heard.length === 4, 'the next output arrives too');
  assert.deepEqual(heard, [
    ['first', 'one'],
    ['third', 'one'],
    ['first', 'two'],
    ['third', 'two'],
  ]);
  assert.equal(w.errors.length, 2);
  assert.match(w.errors[0], /\[hc] a data listener failed.*listener broke/);
  w.engine.close();
});

test('output that came before anyone listened is given to a listener that throws, and to the next chunks', async (t) => {
  const w = await engineWithErrors(t);
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard' }, pid: 7 });
  w.connections[0].firstPaint.set('kept', 'screen');
  const pty = await w.engine.adopt(w.terminals[0], { history: 10 });
  await soon(() => pty._early.length === 1, 'the first paint waits');
  const heard = [];
  assert.doesNotThrow(() =>
    pty.onData((text) => {
      heard.push(text);
      throw new Error('late listener');
    }),
  );
  assert.deepEqual(heard, ['screen']);
  assert.match(w.errors[0], /a data listener failed.*late listener/);
  w.engine.close();
});

test('an exit listener that throws is logged, and the listeners after it still hear of the end', async (t) => {
  const w = await engineWithErrors(t);
  const pty = await openTerminal(w);
  const heard = [];
  pty.onExit((info) => heard.push(['first', info.exitCode]));
  pty.onExit(() => {
    throw new Error('exit listener broke');
  });
  pty.onExit((info) => heard.push(['third', info.exitCode]));
  pty._finish({ exit_code: 4 });
  assert.deepEqual(heard, [
    ['first', 4],
    ['third', 4],
  ]);
  assert.match(w.errors[0], /\[hc] a exit listener failed.*exit listener broke/);
  w.engine.close();
});

test('a terminal that is over tells a listener that comes late, at once, and keeps the end it reported', async (t) => {
  const w = await engineWithErrors(t);
  const pty = await openTerminal(w);
  pty._finish({ exit_code: 3, signal: 'SIGTERM' });
  const heard = [];
  const subscription = pty.onExit((info) => heard.push(info));
  pty.onExit(() => {
    throw new Error('late exit listener');
  });
  assert.deepEqual(heard, [{ exitCode: 3, signal: 'SIGTERM' }]);
  assert.equal(w.errors.length, 1);
  assert.equal(subscription.dispose(), false, 'nothing was kept to be taken away');
  pty._finish({ exit_code: 9 });
  assert.equal(heard.length, 1, 'once');
  w.engine.close();
});

test('what is typed before a terminal is attached is kept up to a limit, and the rest is dropped and said so', async (t) => {
  const hold = [];
  const w = await engineWithErrors(t, [{ onCall: (msg, { go }) => msg.method === 'terminal.attach' && hold.push(go) > 0 }]);
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  await soon(() => hold.length === 1, 'the attach waits');
  pty.write('x'.repeat(200 * 1024));
  pty.write('y'.repeat(100 * 1024));
  pty.write('z'.repeat(50 * 1024));
  assert.deepEqual(w.warnings, ['[hc] typed text dropped: its terminal is not attached']);
  hold[0]();
  await soon(() => pty.channel !== null, 'the terminal is attached');
  await turns();
  const sent = w.typedOn(0);
  assert.deepEqual(
    sent.map(([channel, text]) => [channel, text.length, text[0]]),
    [
      [5, 200 * 1024, 'x'],
      [5, 50 * 1024, 'z'],
    ],
  );
  pty.write('after');
  await turns();
  assert.deepEqual(w.typedOn(0).at(-1), [5, 'after']);
  assert.equal(pty._held, 0, 'what was held is let go once it is sent');
  w.engine.close();
});

test("a terminal that cannot be attached when it is picked up is not kept, and what the core says of it is nobody's", async (t) => {
  const refuse = {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.attach') return false;
      fail('busy', 'try later');
      return true;
    },
  };
  const w = await engineWithErrors(t, [refuse]);
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard' }, pid: 7 });
  const finished = [];
  t.mock.method(HcPty.prototype, '_finish', function recorded() {
    finished.push(this.address);
  });
  await assert.rejects(w.engine.adopt(w.terminals[0]), /diagnostic withheld/);
  w.connections[0].toEngine.write(eventLine('finished', 'kept', { exit_code: 1 }));
  await turns();
  assert.deepEqual(finished, [], 'it is not in the list of terminals that the events reach');
  w.engine.close();
});

test('a terminal that ends while it is picked up has no channel, and tells its end to whoever listens first', async (t) => {
  const hold = [];
  const w = await engineWithErrors(t, [{ onCall: (msg, { go }) => msg.method === 'terminal.attach' && hold.push(go) > 0 }]);
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard' }, pid: 7 });
  const adopting = follow(w.engine.adopt(w.terminals[0]), 'the pick-up');
  await soon(() => hold.length === 1, 'the attach waits');
  w.connections[0].toEngine.write(eventLine('finished', 'kept', { exit_code: 3 }));
  await turns();
  hold[0]();
  const { value: pty } = await adopting();
  assert.equal(pty.channel, null);
  assert.deepEqual(
    w.connections[0].frames.filter((frame) => frame.kind === KIND.CLOSE).map((frame) => frame.channel),
    [5],
    'the channel it was given is hung up',
  );
  const heard = [];
  pty.onExit((info) => heard.push(info));
  assert.deepEqual(heard, [{ exitCode: 3, signal: undefined }]);
  w.engine.close();
});
