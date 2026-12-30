// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/hc-ended.ts, through the engine and a fake herdr-core: a program that is over before it could be attached
// still shows what it wrote and ends as it did, and the terminals the core keeps of ended programs are taken away.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { soon, turns, reconnectingEngine } = require('../testing/hc-fake-core');

const { frameBytes, KIND } = require(srcPaths.file('hc-engine'));

const EVENTS = 1;
const answer = (core, msg, result) => core.toEngine.write(frameBytes(0, KIND.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))));
const finishedEvent = (core, terminal, data) => core.toEngine.write(frameBytes(EVENTS, KIND.DATA, Buffer.from(`${JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'finished', terminal, data } })}\n`)));

/** A core that refuses every attach, as the program is over, and answers `answers` by method ('fails': an error). */
const over = (answers = {}) => ({
  onCall: (msg, { fail, core }) => {
    if (msg.method === 'terminal.attach') fail('finished', 'the terminal has finished');
    else if (!(msg.method in answers)) return false;
    else if (answers[msg.method] === 'fails') fail('broken', 'no answer');
    else answer(core, msg, answers[msg.method]);
    return true;
  },
});
const ENDED = { state: 'finished', reason: 'exited', exit_code: 3, signal: null };

/** A start, with all it says, in order. */
function start(w) {
  const pty = w.engine.spawn('/bin/sh', [], { cwd: '/', labels: { sid: 'brief' } });
  pty.said = [];
  pty.onData((text) => pty.said.push(text));
  pty.onExit((info) => pty.said.push(info));
  return pty;
}
const exitOf = (pty) => pty.said.filter((said) => typeof said !== 'string');

test('a program that ends before it is attached shows what it wrote, then ends as it did, and is taken away', async (t) => {
  const w = await reconnectingEngine(t, [over({ 'terminal.get': ENDED, 'terminal.read': { text: 'no such program\nbye' } })]);
  const pty = start(w);
  await soon(() => w.timers.length === 1, 'what it wrote is shown, and the end waits a moment');
  assert.deepEqual(pty.said, ['no such program\r\nbye\r\n']);
  assert.deepEqual(w.delays, [1000]);
  await w.fireTimer();
  await soon(() => w.callsOn(0).includes('rm t1'), 'it is taken away');
  assert.deepEqual(pty.said.slice(1), [{ exitCode: 3, signal: undefined }]);
  assert.deepEqual(w.callsOn(0), ['run brief', 'attach t1', 'get t1', 'read t1', 'rm t1']);
  assert.equal(w.connections[0].calls.find((call) => call.method === 'terminal.run').params.rm, false, 'the core keeps it when it ends');
  w.engine.close();
});

test('one that wrote nothing ends at once, also when the core names no reason', async (t) => {
  const w = await reconnectingEngine(t, [over({ 'terminal.get': { state: 'finished', signal: 9 }, 'terminal.read': { text: '' }, 'terminal.rm': 'fails' })]);
  const pty = start(w);
  await soon(() => exitOf(pty).length === 1, 'it ends');
  assert.deepEqual(pty.said, [{ exitCode: 0, signal: 9 }]);
  await soon(() => w.callsOn(0).includes('rm t1'), 'it is taken away; a refusal is nothing to say');
  assert.deepEqual(w.timers, []);
  w.engine.close();
});

for (const [how, get] of [
  ['the core cannot say how it ended', 'fails'],
  ['the core says it still runs', { state: 'live' }],
]) {
  test(`when ${how}, the failed attach is said, and its program is not taken for one that may go on`, async (t) => {
    const w = await reconnectingEngine(t, [over({ 'terminal.get': get })]);
    const pty = start(w);
    await soon(() => exitOf(pty).length === 1, 'the start fails');
    assert.match(pty.said[0], /could not start this terminal in herdr-core/);
    assert.deepEqual(exitOf(pty), [{ exitCode: 1, signal: undefined }]);
    w.engine.close();
  });
}

test('an end heard while the terminal is being attached is said after what the program wrote', async (t) => {
  const held = [];
  const w = await reconnectingEngine(t, [{ onCall: (msg, { go }) => msg.method === 'terminal.attach' && held.push(go) > 0 }]);
  const pty = start(w);
  await soon(() => held.length === 1, 'the attach waits');
  finishedEvent(w.connections[0], 't1', { reason: 'exited', exit_code: 0 });
  await turns();
  assert.deepEqual(pty.said, [], 'the end waits for the attach');
  w.connections[0].firstPaint.set('t1', 'all done');
  held[0]();
  await soon(() => exitOf(pty).length === 1, 'the end is said');
  assert.deepEqual(pty.said, ['all done', { exitCode: 0, signal: undefined }]);
  w.engine.close();
});

test('an end heard while an attach that is then cut was on its way is read again after the reconnection', async (t) => {
  const w = await reconnectingEngine(t, [{ onCall: (msg) => msg.method === 'terminal.attach' }, over({ 'terminal.get': ENDED, 'terminal.read': { text: 'last words' } })]);
  const pty = start(w);
  await soon(() => w.connections[0].calls.some((call) => call.method === 'terminal.attach'), 'the attach is sent');
  finishedEvent(w.connections[0], 't1', { reason: 'exited', exit_code: 3 });
  await turns();
  await w.drop();
  assert.deepEqual(pty.said, []);
  await w.fireTimer();
  await soon(() => w.timers.length === 1, 'what it wrote is shown');
  await w.fireTimer();
  await soon(() => exitOf(pty).length === 1, 'the end is said');
  assert.deepEqual(pty.said, ['last words\r\n', { exitCode: 3, signal: undefined }]);
  await w.reconnected();
  w.engine.close();
});

test('a terminal whose program ended while the connection was down ends as the core says it did, with nothing read twice', async (t) => {
  const w = await reconnectingEngine(t, [{}, over({ 'terminal.get': ENDED })]);
  const pty = await w.open();
  await w.drop();
  await w.fireTimer();
  await w.reconnected();
  await soon(() => w.callsOn(1).includes('rm t1'), 'it is taken away');
  assert.deepEqual(pty.exits, [{ exitCode: 3, signal: undefined }]);
  assert.ok(!w.callsOn(1).includes('read t1'), 'its screen was shown before the drop');
  w.engine.close();
});

test('one the core cannot say the end of is tried again, then lost', async (t) => {
  const w = await reconnectingEngine(t, [{}, over({ 'terminal.get': 'fails' })]);
  const pty = await w.open();
  await w.drop();
  await w.fireTimer();
  await w.fireTimer();
  await w.fireTimer();
  await w.reconnected();
  assert.deepEqual(pty.exits, [{ exitCode: 0, signal: undefined, lost: true }]);
  w.engine.close();
});

test('the ended program of an earlier run, which the subscription names too, hides nothing of what the core says', async (t) => {
  const earlier = { address: 'old', state: 'finished', reason: 'exited', labels: { app: 'axiboard' } };
  const onCall = (msg, { fail, core }) => {
    if (msg.method === 'events.subscribe') answer(core, msg, { seq: 0, channel: EVENTS, terminals: [earlier] });
    else if (msg.method === 'probe') fail('internal', 'cannot start "/no/such/program"');
    else return false;
    return true;
  };
  const w = await reconnectingEngine(t, [{ onCall }]);
  await w.engine.list();
  await assert.rejects(w.engine._call('probe'), { message: 'cannot start "/no/such/program"' });
  w.engine.close();
});

test('the terminals of programs that ended with nobody there are taken away, not those the engine still has', async (t) => {
  const w = await reconnectingEngine(t);
  const pty = await w.open();
  w.terminals[0].state = 'finished';
  const app = { app: 'axiboard' };
  w.terminals.push({ address: 'old', state: 'finished', labels: app }, { address: 'running', state: 'live', labels: app });
  await w.engine.removeEnded();
  assert.deepEqual(w.callsOn(0).slice(2), ['list', 'rm old']);
  assert.equal(w.connections[0].calls.find((call) => call.method === 'terminal.list').params.all, true);
  assert.deepEqual(pty.exits, []);
  w.engine.close();
});

for (const [what, answers] of [
  ['the core cannot list them', { 'terminal.list': 'fails' }],
  ['the list it answers has none', { 'terminal.list': {} }],
]) {
  test(`when ${what}, nothing is taken away`, async (t) => {
    const w = await reconnectingEngine(t, [over(answers)]);
    await w.engine.removeEnded();
    assert.equal(w.warned.filter((text) => /could not take away the terminals that have ended/.test(text)).length, answers['terminal.list'] === 'fails' ? 1 : 0);
    assert.ok(!w.callsOn(0).some((call) => call.startsWith('rm')));
    w.engine.close();
  });
}
