// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The MCP handler (session-control-mcp.ts) over a control that says more to some callers, as the one with the merge
// queue's tools does.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { createRpcHandler } = require('../src/main/session-control-mcp');
const { INSTRUCTIONS } = require('../src/main/session-control-tools');

test('the list of tools and the instructions are asked for who calls, with the folder of its connection', async () => {
  const asked = [];
  const control = {
    tools: () => [{ name: 'own' }],
    toolsFor: async (asker) => {
      asked.push(asker);
      return [{ name: 'land' }];
    },
    instructionsFor: async (asker) => (asker.callerId ? 'One line more.' : ''),
  };
  const handle = createRpcHandler({ control, log: { error: () => {} }, appVersion: '1.0.0' });
  const known = { resolveCaller: async () => ({ ok: true, callerId: 's1' }), signal: new AbortController().signal };
  const unknown = { ...known, resolveCaller: () => ({ ok: false, error: 'no' }), folder: '/work' };
  const ask = async (method, context) => (await handle({ jsonrpc: '2.0', id: 1, method }, context)).result;
  assert.deepEqual((await ask('tools/list', known)).tools, [{ name: 'land' }]);
  assert.equal((await ask('initialize', known)).instructions, `${INSTRUCTIONS}\nOne line more.`);
  await ask('tools/list', unknown);
  assert.equal((await ask('initialize', unknown)).instructions, INSTRUCTIONS);
  assert.deepEqual(asked, [{ callerId: 's1' }, { callerId: null, folder: '/work' }]);
});
