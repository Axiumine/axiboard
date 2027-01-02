// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worst case of each way a wait ends, instant by instant: the wait closes, the session has a moment to go on, the CLI
// says by itself that it is idle, and the time of the wait is over. None of them may say "finished" of a session that goes
// on, nor leave one "awaiting" for ever. Times are in milliseconds from the moment the wait closes, 20 ms a step.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { world, settle, TICK_MS } = require('./helpers/session-awaiting-world');

const { SETTLE_MS, LATE_SETTLE_MS } = require(paths.file('src/main/session-awaiting.ts'));
const { FINISHED_DELAY_MS } = require(paths.file('session-alerts'));
const { IDLE_DELAY_MS, ENTER_AFTER_MS, CHECK_AFTER_MS } = require(paths.file('squad-delivery'));

const MINUTE = 60_000;
/** The step of `follow`, and what a busy computer may add. */
const isNear = (ms, expected) => assert.ok(ms >= expected - 20 && ms <= expected + 120, `${ms} is not about ${expected}`);

/** A session that waits with a call for another, its turn over. */
async function onACall(h) {
  for (const id of ['a', 'b']) h.open(id);
  for (const id of ['a', 'b']) await h.busy(id, true);
  const call = h.call('a', 'wait_for_sessions', { sessionIds: ['b'], timeoutSeconds: 570 });
  await h.busy('a', false);
  return call;
}

/** A session that waits with wait_until, its turn over. */
async function onARow(h, spec = { kind: 'file', path: '/repo/done', stamp: 'none yet' }, lasts = 10 * MINUTE) {
  h.open('a');
  await h.busy('a', true);
  h.waits.add('a', null, { spec, lasts });
  await h.busy('a', false);
}

test('a call that closes: its result starts a turn at once, and nothing is said', async (t) => {
  const h = world(t);
  await onACall(h);
  await h.busy('b', false);
  setTimeout(() => h.busy('a', true), 30); // as measured: 10 to 30 ms
  const seen = await h.follow('a', MINUTE);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'working'],
  );
  assert.deepEqual(
    h.said.filter(([id]) => id === 'a'),
    [],
  );
});

test('a call that closes and starts nothing: finished after the settle, said once, also when the CLI says that it is idle', async (t) => {
  const h = world(t);
  await onACall(h);
  await h.busy('b', false);
  const closed = Date.now();
  const seen = await h.follow('a', 40_000);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'idle'],
  );
  isNear(seen[1][0], SETTLE_MS);
  h.emit('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  await h.pass(MINUTE);
  const said = h.said.filter(([id]) => id === 'a');
  assert.equal(said.length, 1);
  isNear(said[0][2] - closed, SETTLE_MS + FINISHED_DELAY_MS);
});

test('the idle notice of the CLI in the middle of the settle says nothing early', async (t) => {
  const h = world(t);
  await onACall(h);
  await h.busy('b', false);
  await h.pass(5000);
  h.emit('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  await h.pass(5000);
  assert.deepEqual(
    h.said.filter(([id]) => id === 'a'),
    [],
  );
  assert.equal(h.stateNow('a'), 'awaiting');
});

test('a wait_until that closes: the line is typed, and typed again when it was lost, before the session is taken for finished', async (t) => {
  for (const [lost, starts] of [
    [0, IDLE_DELAY_MS + ENTER_AFTER_MS + 60],
    [1, IDLE_DELAY_MS + ENTER_AFTER_MS + CHECK_AFTER_MS - ENTER_AFTER_MS + ENTER_AFTER_MS + 60],
  ]) {
    const h = world(t);
    await onARow(h);
    h.answers('a', lost);
    await h.pass(TICK_MS);
    assert.deepEqual(h.waits.list(), [], 'the look closed it');
    const seen = await h.follow('a', MINUTE);
    assert.deepEqual(
      seen.map(([, state]) => state),
      ['awaiting', 'working'],
      `with ${lost} lines lost`,
    );
    isNear(seen[1][0], starts);
    assert.ok(starts + 4000 < SETTLE_MS, 'with seconds to spare');
    assert.deepEqual(h.said, []);
  }
});

test('a wait_until whose line is lost for good: finished, said once', async (t) => {
  const h = world(t);
  await onARow(h);
  await h.pass(TICK_MS);
  const seen = await h.follow('a', MINUTE);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'idle'],
  );
  isNear(seen[1][0], SETTLE_MS);
  assert.equal(h.said.length, 1);
});

test('the time of a wait_until is over just after a look: the next one is half a minute later, and the line may be lost once', async (t) => {
  const h = world(t);
  h.hang();
  await onARow(h, { kind: 'session', sessionId: 'nobody-yet' }, 5 * MINUTE);
  h.open('nobody-yet');
  await h.busy('nobody-yet', true);
  h.answers('a', 1);
  await h.pass(5 * MINUTE);
  const over = h.follow('a', 2 * MINUTE);
  setTimeout(() => void h.waits.tick(), TICK_MS - 20);
  const seen = await over;
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'working'],
  );
  isNear(seen[1][0], TICK_MS + IDLE_DELAY_MS + CHECK_AFTER_MS + ENTER_AFTER_MS + 60);
  assert.ok(seen[1][0] + 4000 < LATE_SETTLE_MS, 'with seconds to spare');
  assert.deepEqual(h.said, []);
});

test('a look of the waits that never comes back: the session does not await for ever', async (t) => {
  const h = world(t);
  h.hang();
  await onARow(h, undefined, 5 * MINUTE);
  await h.pass(5 * MINUTE);
  const seen = await h.follow('a', 2 * MINUTE);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'idle'],
  );
  isNear(seen[1][0], LATE_SETTLE_MS);
  assert.equal(h.waits.list().length, 1, 'the row is still there');
  await h.busy('a', true);
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'idle', 'and holds nothing any more');
  assert.deepEqual(
    h.said.map(([, kind]) => kind),
    ['finished'],
  );
});

test('a wait_until that closes while a turn goes on: its line comes after that turn, which is not the end', async (t) => {
  const h = world(t);
  await onARow(h);
  await h.busy('a', true); // the user writes
  h.answers('a', 1);
  await h.pass(3 * MINUTE);
  assert.deepEqual(h.waits.list(), []);
  await h.busy('a', false);
  const seen = await h.follow('a', MINUTE);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'working'],
  );
  assert.deepEqual(h.said, []);
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'idle', 'the turn the line began is the last');
  await h.pass(FINISHED_DELAY_MS);
  assert.equal(h.said.length, 1);
});

test('a call that closes while a turn goes on gives it its result: that turn is the last', async (t) => {
  const h = world(t);
  const call = await onACall(h);
  await h.busy('a', true);
  await h.busy('b', false);
  await call.over;
  await h.busy('a', false);
  assert.equal(h.stateNow('a'), 'idle');
});

test('a call that reaches its time ends then, and the session awaits no longer than its settle', async (t) => {
  const h = world(t);
  const call = await onACall(h);
  await h.pass(570_000 - 20, 1000);
  assert.equal(call.answer, undefined);
  const seen = await h.follow('a', MINUTE);
  assert.equal(call.answer.value.timedOut, true);
  assert.deepEqual(
    seen.map(([, state]) => state),
    ['awaiting', 'idle'],
  );
  isNear(seen[1][0], SETTLE_MS + 20);
  await settle();
  assert.deepEqual(h.errors, []);
});
