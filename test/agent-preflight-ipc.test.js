// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks before an agent's start (agents/ipc-preflight.ts): the request is read field by field, so that a
// page cannot say what only main knows of a start.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { registerAgentPreflight } = require(paths.file('src/main/agents/ipc-preflight'));

const GOOD = { profileId: 'a1', projectId: 'p1', projectPath: '/work/fernwood-shop' };

function handler(check = async (request) => ({ asked: request })) {
  const handlers = {};
  registerAgentPreflight({ handle: (channel, fn) => (handlers[channel] = fn) }, { check });
  return (request) => handlers['check-agent-start']({}, request);
}

test('only the known fields reach the check', async () => {
  const ask = handler();
  assert.deepEqual(await ask({ ...GOOD, bySession: true, refusal: 'no', readOnly: 'yes' }), { asked: GOOD });
  assert.deepEqual(await ask({ ...GOOD, projectId: null, projectPath: '', cli: 'codex', readOnly: true, claudeConfigDir: '/acc' }), {
    asked: { profileId: 'a1', projectId: null, projectPath: '', cli: 'codex', readOnly: true, claudeConfigDir: '/acc' },
  });
});

test('a wrong request is answered with an error, and the check is not run', async () => {
  const ask = handler(async () => assert.fail('checked'));
  const bad = [undefined, 'a1', { ...GOOD, profileId: 7 }, { ...GOOD, profileId: 'x'.repeat(201) }, { ...GOOD, projectId: undefined }, { ...GOOD, projectPath: '/a\0b' }, { ...GOOD, projectPath: `/${'x'.repeat(4096)}` }, { ...GOOD, claudeConfigDir: null }];
  for (const request of bad) assert.deepEqual(await ask(request), { error: 'This is not a request to start an agent.' });
  assert.deepEqual(await ask({ ...GOOD, cli: 'hermes' }), { error: 'Invalid CLI' });
});

test('a check that fails is answered with its message', async () => {
  const ask = handler(async () => {
    throw new Error('the database is closed');
  });
  assert.deepEqual(await ask(GOOD), { error: 'the database is closed' });
});
