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

/** The sizes the engine sent for a terminal's channel, as [cols, rows]. */
const resizes = (w) => w.connections[0].frames.filter((frame) => frame.kind === KIND.RESIZE).map(({ payload }) => [payload.readUInt16LE(0), payload.readUInt16LE(2)]);
const attaches = (w) => w.connections[0].calls.filter((call) => call.method === 'terminal.attach').map(({ params }) => [params.cols, params.rows, params.history]);

test('a size that comes while the terminal is being attached is sent once it is', async (t) => {
  const held = [];
  const w = await engineWithErrors(t, [{ onCall: (msg, { go }) => msg.method === 'terminal.attach' && held.push(go) > 0 }]);
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  await soon(() => held.length === 1, 'the attach waits');
  pty.resize(88, 38);
  held[0]();
  await soon(() => resizes(w).length === 1, 'the size is sent after the attach');
  assert.deepEqual([attaches(w), resizes(w)], [[[120, 30, 0]], [[88, 38]]]);
  w.engine.close();
});

test('a program is started at the size its view has said by then', async (t) => {
  const w = await engineWithErrors(t);
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/' });
  pty.resize(88, 38);
  await soon(() => pty.channel !== null, 'the terminal is attached');
  assert.deepEqual(w.connections[0].calls.find((call) => call.method === 'terminal.run').params.size, { cols: 88, rows: 38 });
  await turns();
  assert.deepEqual(resizes(w), [], 'nothing changed during the attach');
  w.engine.close();
});

/** A terminal picked up at 200x120, the size the core gives one that nobody views. */
async function pickedUp(t, plan = {}, kind = 'terminal') {
  const w = await engineWithErrors(t, [plan]);
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard', kind }, pid: 7, cols: 200, rows: 120 });
  w.connections[0].firstPaint.set('kept', 'painted wide');
  const pty = await w.engine.adopt(w.terminals[0], { history: 1000 });
  const out = [];
  pty.onData((text) => out.push(text));
  await soon(() => out.length === 1, 'the first paint');
  return Object.assign(w, { pty, out, channel: pty.channel });
}

test('a picked up terminal is painted again, once, for the first view of another size', async (t) => {
  const w = await pickedUp(t);
  w.connections[0].firstPaint.set('kept', 'painted again');
  w.pty.resize(108, 38);
  await soon(() => w.out.length === 3, 'the screen is painted again');
  assert.deepEqual(w.out, ['painted wide', '\x1bc', 'painted again'], 'what was shown gives way to it');
  assert.notEqual(w.pty.channel, w.channel);
  const closed = w.connections[0].frames.filter((frame) => frame.kind === KIND.CLOSE).map((frame) => frame.channel);
  assert.deepEqual(closed, [w.channel], 'the stream it had is closed');
  w.pty.resize(100, 30);
  await soon(() => resizes(w).length === 2, 'a later size is only sent');
  await turns();
  assert.deepEqual(attaches(w), [
    [200, 120, 1000],
    [108, 38, 5000],
  ]);
  w.engine.close();
});

/** The lines that came after the pick-up, then a view of another size: is the screen painted again? */
async function paintedAfter(t, lines, kind) {
  const w = await pickedUp(t, {}, kind);
  // In two pieces, as they add up.
  w.connections[0].stream('kept', 'x\n'.repeat(lines - 1));
  w.connections[0].stream('kept', 'x\n');
  await soon(() => w.out.length === 3, 'the lines have come');
  w.pty.resize(108, 38);
  await soon(() => resizes(w).length === 1, 'the size is sent');
  await turns();
  w.engine.close();
  return attaches(w).length === 2;
}

test('a plain terminal is painted again only while what it was painted with is in sight: later that would lose lines', async (t) => {
  // The 1000 lines of history, the 120 of the screen, and a screen more.
  assert.equal(await paintedAfter(t, 1239, 'terminal'), true);
  assert.equal(await paintedAfter(t, 1240, 'terminal'), false);
  assert.equal(await paintedAfter(t, 1240, 'cli'), true, 'a CLI draws over its own lines');
});

test('a view of the size a picked up terminal was painted at leaves it as it is', async (t) => {
  const w = await pickedUp(t);
  w.pty.resize(200, 120);
  await soon(() => resizes(w).length === 1, 'the size is sent');
  await turns();
  assert.deepEqual([attaches(w), w.out], [[[200, 120, 1000]], ['painted wide']]);
  w.engine.close();
});

test('a picked up terminal that cannot be painted again says so, and keeps its stream', async (t) => {
  let attached = 0;
  const w = await pickedUp(t, {
    onCall: (msg, { fail }) => {
      if (msg.method !== 'terminal.attach' || ++attached === 1) return false;
      fail('busy', 'try later');
      return true;
    },
  });
  w.pty.resize(108, 38);
  await soon(() => w.warnings.length === 1, 'the failure is said');
  assert.match(w.warnings[0], /could not paint kept again/);
  w.connections[0].stream('kept', 'still here');
  await soon(() => w.out.length === 2, 'the stream it had goes on');
  assert.equal(w.pty.channel, w.channel);
  w.engine.close();
});

test('whether the shell is in front is known by the process the core says is there', async (t) => {
  const w = await engineWithErrors(t);
  w.terminals.push({ address: 'kept', state: 'live', labels: { app: 'axiboard' }, pid: 7, foreground: { name: 'sleep', pid: 9 } });
  const pty = await w.engine.adopt(w.terminals[0]);
  assert.deepEqual([pty.process, pty.shellInFront], ['sleep', false]);
  const said = (data) => w.connections[0].toEngine.write(eventLine('foreground', 'kept', data));
  said({ name: 'bash', pid: 7 });
  await soon(() => pty.process === 'bash', 'the shell is back');
  assert.equal(pty.shellInFront, true);
  said({ name: 'vim' });
  await soon(() => pty.process === 'vim', 'a core that names no process');
  assert.equal(pty.shellInFront, true);
  said(undefined);
  await soon(() => pty.process === '', 'nothing is in front');
  assert.equal(pty.shellInFront, true);
  w.engine.close();
});
