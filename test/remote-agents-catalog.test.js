// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device may ask of the catalog of ready agents (src/main/remote-agents-catalog.ts): each method is the
// window's own handler, reached only with the parameters it takes.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('src/main/remote-api.ts'));

const calls = [];
const api = createRemoteApi({
  getHandler: (channel) => ({
    fn: (_event, ...args) => {
      calls.push([channel, args]);
      return { reached: channel };
    },
  }),
});
const before = new Set(api.capabilities());
require(paths.file('src/main/remote-agents-catalog.ts'));
const added = api.capabilities().filter((method) => !before.has(method));

const long = 'x'.repeat(201);
const METHODS = {
  'get-session-agents': { ok: ['s1'], bad: [[], [1], ['s1', 'x']] },
  'get-agent-catalog': { ok: [], bad: [['x']] },
  'get-catalog-agent': { ok: ['debugger'], bad: [[], [''], [7], [long], ['a', 'b']] },
  'get-catalog-skill': { ok: ['double-check'], bad: [[], [''], [null]] },
  'get-catalog-skill-file': { ok: ['double-check', 'references/list.md'], bad: [['double-check'], ['', 'a.md'], ['double-check', long]] },
  'adopt-catalog-agent': { ok: ['debugger'], bad: [[], [''], [{ id: 'debugger' }]] },
  'get-agent-skill-file': {
    ok: ['s1', 'references/list.md', false],
    bad: [
      ['s1', 'a.md'],
      ['s1', 'a.md', 'yes'],
      ['', 'a.md', true],
    ],
  },
};

test('the catalog adds these methods and no other', () => {
  assert.deepEqual(added.sort(), Object.keys(METHODS).sort());
});

for (const [method, { ok, bad }] of Object.entries(METHODS)) {
  test(`${method} reaches the window's handler only with the parameters it takes`, async () => {
    calls.length = 0;
    assert.deepEqual(await api.call(method, ok), { result: { reached: method } });
    assert.deepEqual(calls, [[method, ok]]);
    for (const args of bad) assert.match((await api.call(method, args)).error, /^Wrong parameter/, JSON.stringify(args));
    assert.equal(calls.length, 1, 'nothing refused reached the engine');
  });
}
