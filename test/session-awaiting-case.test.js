// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that ended its turn with a wait_for_sessions still open, as Claude Code does when it moves the call to the
// background: it is not finished, for the sessions that wait for it and for the user.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { world, settle } = require('./helpers/session-awaiting-world');

const MINUTE = 60_000;

test('a session whose turn is over while it waits for another is awaiting, and finished only once nothing wakes it', async (t) => {
  const h = world(t);
  for (const id of ['a', 'b', 'c']) h.open(id);
  for (const id of ['a', 'b', 'c']) await h.busy(id, true);
  const waits = h.call('a', 'wait_for_sessions', { sessionIds: ['b'], timeoutSeconds: 570 });
  await h.pass(2 * MINUTE);
  await h.busy('a', false);
  assert.equal((await h.row('a')).state, 'awaiting');

  const third = h.call('c', 'wait_for_sessions', { sessionIds: ['a'], timeoutSeconds: 570 });
  // Claude Code's own "waiting for your input", a minute after the turn.
  await h.pass(MINUTE);
  h.emit('terminal-notification', 'a', 'Claude is waiting for your input', 'idle');
  await h.pass(MINUTE);
  assert.equal(third.answer, undefined, 'a is not done for the session that waits for it');
  assert.deepEqual(h.said, [], 'nothing is said of a');

  await h.busy('b', false);
  await waits.over;
  assert.deepEqual(waits.answer.value.done, [{ sessionId: 'b', state: 'idle' }]);
  assert.equal(h.stateNow('a'), 'awaiting', 'it has a moment to go on');
  assert.equal(third.answer, undefined);

  // It does not go on.
  await h.pass(MINUTE);
  await settle();
  assert.equal(h.stateNow('a'), 'idle');
  assert.deepEqual(third.answer?.value.done, [{ sessionId: 'a', state: 'idle' }]);
  assert.deepEqual(
    h.said.filter(([id]) => id === 'a').map(([, kind]) => kind),
    ['finished'],
    'said once',
  );
  assert.deepEqual(h.errors, []);
});
