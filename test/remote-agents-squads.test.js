// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device may ask of the squads of agents and of their JSON files (src/main/remote-agents-squads.ts): each
// method is the window's own handler, reached only with the parameters it takes.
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
const heardBefore = api.forwardsEvent('agent-squads-changed');
require(paths.file('src/main/remote-agents-squads.ts'));
const added = api.capabilities().filter((method) => !before.has(method));

const member = { agent: 'debugger', part: '' };
const squad = { name: 'Fixers', purpose: 'Fix', how: '', members: [member, { squad: 'docs-squad', part: 'Writes' }] };
const one = { ok: ['docs-squad'], bad: [[], [''], [7], ['x'.repeat(201)], ['a', 'b']] };
const none = { ok: [], bad: [['x']] };
const METHODS = {
  'get-agent-squads': none,
  'save-agent-squad': {
    ok: [null, squad],
    bad: [
      [null],
      ['', squad],
      ['docs-squad', { ...squad, origin: 'default' }],
      [null, { ...squad, name: 'x'.repeat(61) }],
      [null, { ...squad, purpose: 'x'.repeat(201) }],
      [null, { ...squad, how: 'x'.repeat(4001) }],
      [null, { ...squad, members: Array(7).fill(member) }],
      [null, { ...squad, members: [{ agent: 'debugger' }] }],
      [null, { ...squad, members: [{ ...member, part: 'x'.repeat(401) }] }],
      [null, { ...squad, members: [{ ...member, problem: '' }] }],
      [null, { name: 'Fixers' }],
    ],
  },
  'duplicate-agent-squad': one,
  'delete-agent-squad': one,
  'restore-agent-squad': one,
  'restore-default-squads': none,
  'get-changed-agents': none,
  'restore-default-agent': one,
  'restore-default-agents': none,
  'get-agents-file': { ok: ['squads', null], bad: [['squads'], ['notes', null], ['agents', '']] },
  'read-agents-file': { ok: ['{}'], bad: [[], [''], [{}], ['x'.repeat(8 * 1024 * 1024 + 1)]] },
  'import-agents-file': one,
};

test('the squads add these methods and no other, and devices hear when they change', () => {
  assert.deepEqual(added.sort(), Object.keys(METHODS).sort());
  assert.deepEqual([heardBefore, api.forwardsEvent('agent-squads-changed')], [false, true]);
});

for (const [method, { ok, bad }] of Object.entries(METHODS)) {
  test(`${method} reaches the window's handler only with the parameters it takes`, async () => {
    calls.length = 0;
    assert.deepEqual(await api.call(method, ok), { result: { reached: method } });
    assert.deepEqual(calls, [[method, ok]]);
    for (const args of bad) assert.match((await api.call(method, args)).error, /^Wrong parameter/, JSON.stringify(args).slice(0, 200));
    assert.equal(calls.length, 1, 'nothing refused reached the engine');
  });
}
