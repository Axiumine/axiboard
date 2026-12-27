// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A kept OpenCode session shows what it does as soon as it is picked up.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { adoptOpencode } = require(srcPaths.file('app/opencode-kept-state'));

/** Picks up a session whose service answers `answer`; what was told, once it has. */
async function adopt(answer, { session = {}, replaced = false } = {}) {
  const told = [];
  const warned = [];
  const adopted = [];
  const activeSessions = new Map([['s', replaced ? {} : session]]);
  adoptOpencode(
    {
      activeSessions,
      opencodeTools: { adopted: (...args) => adopted.push(args), state: () => answer() },
      emit: (...args) => told.push(args),
      log: { warn: (...args) => warned.push(args) },
    },
    { sessionId: 's', session, labels: { sid: 's' } },
    'graph',
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(adopted, [['s', session, { sid: 's' }, { graph: 'graph' }]]);
  return { told, warned, session };
}

test('a session at work is busy', async () => {
  const { told, session } = await adopt(async () => 'working');
  assert.deepEqual(told, [['cli-busy-state', 's', true]]);
  assert.equal(session._cliBusy, true);
});

test('a session that waits asks for attention', async () => {
  const { told, session } = await adopt(async () => 'waiting');
  assert.deepEqual(told, [['terminal-notification', 's', 'Needs your input', 'attention']]);
  assert.equal(session._needsAttention, true);
});

test('idle, unknown or no answer says nothing, and neither does an answer a record or the end got before', async () => {
  for (const answer of [async () => 'idle', async () => 'unknown', async () => null, () => null]) {
    assert.deepEqual((await adopt(answer)).told, []);
  }
  for (const options of [{ session: { _recordsHeard: true } }, { session: { exited: true } }, { replaced: true }]) {
    assert.deepEqual((await adopt(async () => 'working', options)).told, []);
  }
});

test('a service that fails is logged, not thrown', async () => {
  const { told, warned } = await adopt(async () => {
    throw new Error('gone');
  });
  assert.deepEqual([told, warned.length], [[], 1]);
});
