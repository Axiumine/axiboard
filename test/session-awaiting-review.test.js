// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions that await (session-awaiting.ts), and who is not one of the two ends of a wait: the user who writes to one, the
// session that waits for others that wait for each other, a computer that slept.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { world, settle, START, TICK_MS } = require('./helpers/session-awaiting-world');
const { applyStatusReport } = require(paths.file('cli-state'));

const MINUTE = 60_000;
const IN_CIRCLE = 'It was waiting for a session that waits for it in turn: neither would have gone on.';
const awaits = (h, id, sessionIds, more = {}) => h.call(id, 'wait_for_sessions', { sessionIds, timeoutSeconds: 570, ...more });
const finished = (h, id) => h.said.filter(([of, kind]) => of === id && kind === 'finished').length;
const isAnswering = (h, id) => h.sessions.get(id)._awaiting?.answering === true;

async function working(h, ...ids) {
  for (const id of ids) {
    h.open(id);
    await h.busy(id, true);
  }
}

/** The user types to a session and sends it; its turn then takes 20 seconds. */
async function asks(h, id) {
  h.wiring.delivery.onUserInput(id, 'how far are you?');
  h.wiring.delivery.onUserInput(id, '\r');
  await h.busy(id, true);
  await h.pass(20_000);
  await h.busy(id, false);
  await h.pass(3000);
}

test('the end of an answer to the user is told while the session still awaits, and the end of all once more', async (t) => {
  const h = world(t);
  await working(h, 'a');
  h.waits.add('a', null, { spec: { kind: 'time', at: START + 60 * MINUTE }, lasts: 61 * MINUTE });
  await h.busy('a', false);
  await h.pass(3000);
  assert.equal(finished(h, 'a'), 0);
  await asks(h, 'a');
  assert.equal(finished(h, 'a'), 1, 'the user asked for this one');
  assert.equal(h.stateNow('a'), 'awaiting');

  // A message of the squad starts a turn that the user did not ask for.
  h.answers('a');
  h.wiring.delivery.enqueue('a', 'axiboard: message 0001 from lead. Run the read_messages tool.');
  await h.pass(3000);
  assert.equal(h.stateNow('a'), 'working');
  await h.busy('a', false);
  await h.pass(3000);
  assert.equal(finished(h, 'a'), 1);

  await h.pass(61 * MINUTE, 5000);
  assert.equal(h.stateNow('a'), 'working', 'its time woke it');
  await h.busy('a', false);
  await h.pass(3000);
  assert.equal(finished(h, 'a'), 2);
});

test('an answer told is not the end: when the wait ends and starts nothing, the end is told too', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  const over = new AbortController();
  const call = h.call('a', 'wait_for_sessions', { sessionIds: ['b'], timeoutSeconds: 570 }, over.signal);
  call.over.catch(() => {});
  await h.busy('a', false);
  await asks(h, 'a');
  h.emit('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  await h.pass(3000);
  assert.equal(finished(h, 'a'), 1, 'its idle notice says the same end');
  over.abort();
  await h.pass(MINUTE);
  assert.equal(finished(h, 'a'), 2);
});

/** What its CLI says of a session, as its terminal brings it, and the time it stays so. */
async function reports(h, id, state, ms = 10_000) {
  for (const [channel, ...args] of applyStatusReport(h.sessions.get(id), { state })) h.emit(channel, id, ...args);
  await h.pass(ms);
}

test('an answer that stops for a permission goes on once the user gives it, and its end is told', async (t) => {
  const h = world(t);
  await working(h, 'a');
  h.waits.add('a', null, { spec: { kind: 'time', at: START + 60 * MINUTE }, lasts: 61 * MINUTE });
  await reports(h, 'a', 'idle');
  h.wiring.delivery.onUserInput('a', 'how far are you?\r');
  for (const state of ['busy', 'attention']) await reports(h, 'a', state);
  assert.deepEqual([h.said.at(-1)[1], finished(h, 'a')], ['attention', 0]);
  h.wiring.delivery.onUserInput('a', '1\r');
  for (const state of ['busy', 'idle']) await reports(h, 'a', state);
  assert.equal(finished(h, 'a'), 1);
  assert.equal(h.stateNow('a'), 'awaiting');

  // A turn that the user did not ask for may stop for a permission too: its end is not told.
  for (const state of ['busy', 'attention', 'busy', 'idle']) await reports(h, 'a', state);
  assert.equal(finished(h, 'a'), 1);
});

test('only what the user sends to a session that awaits asks for an answer', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b');
  h.wiring.delivery.onUserInput('a', 'do this\r');
  h.wiring.delivery.onUserInput('gone', 'do this\r');
  awaits(h, 'a', ['b']);
  await h.busy('a', false);
  assert.equal(isAnswering(h, 'a'), false, 'it was sent before the wait');
  h.wiring.delivery.onUserInput('a', 'not sent');
  assert.equal(isAnswering(h, 'a'), false);
  h.sessions.get('a')._needsAttention = true;
  h.wiring.delivery.onUserInput('a', '\r');
  assert.equal(isAnswering(h, 'a'), false, 'it chose an answer to a question');
  delete h.sessions.get('a')._needsAttention;
  assert.equal(await h.wiring.delivery.sendNow('b', 'x'), 'not-ready');
  const sent = h.wiring.delivery.sendNow('a', 'how far are you?');
  await h.pass(3000);
  assert.equal(await sent, 'sent');
  assert.equal(isAnswering(h, 'a'), true, 'said aloud, it is the user all the same');
});

test('a session that only asks for a permission is in no circle', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'o');
  awaits(h, 'a', ['b']);
  h.sessions.get('a')._needsAttention = true;
  const open = awaits(h, 'o', ['a']);
  await settle();
  assert.deepEqual(open.answer.value.done, [{ sessionId: 'a', state: 'waiting' }]);
});

test('who waits for two that wait for each other goes on waiting: only the two are let go', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'o', 'p');
  const lead = awaits(h, 'o', ['a', 'b']);
  const above = awaits(h, 'p', ['o']);
  await h.busy('o', false);
  const first = awaits(h, 'a', ['b']);
  await h.busy('a', false);
  const second = awaits(h, 'b', ['a']);
  await settle();
  assert.deepEqual(second.answer.value.done, [{ sessionId: 'a', state: 'idle', note: IN_CIRCLE }]);
  await h.pass(MINUTE);
  assert.deepEqual([first.answer, lead.answer, above.answer], [undefined, undefined, undefined], 'b goes on, and a waits for it');
  await h.busy('b', false);
  await settle();
  for (const call of [first, lead]) assert.deepEqual(call.answer.value.done, [{ sessionId: 'b', state: 'idle' }], 'now it is done');
  assert.equal(above.answer, undefined);
});

test('wait_until opens a circle for who is in it, in words that say so, and for nobody else', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'o');
  const lasts = 60 * MINUTE;
  h.waits.add('o', null, { spec: { kind: 'session', sessionId: 'a' }, lasts });
  h.waits.add('a', null, { spec: { kind: 'session', sessionId: 'b' }, lasts });
  h.waits.add('b', null, { spec: { kind: 'session', sessionId: 'a' }, lasts });
  for (const id of ['o', 'a', 'b']) await h.busy(id, false);
  for (const id of ['o', 'a', 'b']) assert.equal(h.stateNow(id), 'awaiting');
  h.answers('a');
  await h.pass(MINUTE + TICK_MS);
  assert.deepEqual(
    h.waits.list().map(({ sessionId }) => sessionId),
    ['o', 'b'],
    'a is woken first, and then b waits for a session that works',
  );
  assert.deepEqual(h.woken, [['a', 'Session b waits for you in turn: neither would have gone on.']]);
});

test('after a sleep that stopped the timers and not the clock, a call that is open still counts', async (t) => {
  const h = world(t);
  await working(h, 'a', 'b', 'o');
  const call = awaits(h, 'a', ['b']);
  const outer = awaits(h, 'o', ['a']);
  await h.busy('a', false);
  h.sleep(60 * MINUTE);
  h.emit('cli-busy-state', 'b', true);
  await h.pass(MINUTE);
  assert.equal(h.stateNow('a'), 'awaiting');
  assert.deepEqual([call.answer, outer.answer, finished(h, 'a')], [undefined, undefined, 0]);
  await h.busy('b', false);
  await settle();
  assert.deepEqual(
    call.answer.value.done.map(({ sessionId }) => sessionId),
    ['b'],
  );
  await h.busy('a', true);
  await h.busy('a', false);
  await h.pass(3000);
  assert.equal(finished(h, 'a'), 1);
});
