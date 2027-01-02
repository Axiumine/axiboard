// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// one-list.ts: what the one list of projects and sessions shows, and where the projects without sessions go.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LIST_VIEWS, listChoice, emptyLast, emptyWords, byAgent } = require('../shared/src/one-list');

test('the list starts by project with every project in it, and keeps what was chosen', () => {
  const first = { view: 'projects', showsEmpty: true };
  for (const saved of [undefined, null, 'sessions', 3, {}, { view: 'other', showsEmpty: 'no' }]) assert.deepEqual(listChoice(saved), first);
  assert.deepEqual(listChoice({ view: 'sessions', showsEmpty: false }), { view: 'sessions', showsEmpty: false });
  assert.equal(listChoice({ view: 'agents' }).view, 'agents');
  assert.deepEqual(
    LIST_VIEWS.map(([view]) => view),
    ['projects', 'agents', 'sessions'],
  );
});

test('the projects without sessions come last, in their order, or are left out', () => {
  const projects = [
    { id: 'a', sessions: 0 },
    { id: 'b', sessions: 2 },
    { id: 'c', sessions: 0 },
    { id: 'd', sessions: 1 },
  ];
  const ids = (showsEmpty) => emptyLast(projects, ({ sessions }) => sessions > 0, showsEmpty).map(({ id }) => id);
  assert.deepEqual(ids(true), ['b', 'd', 'a', 'c']);
  assert.deepEqual(ids(false), ['b', 'd']);
});

test('the sessions stand under their agents, the newest first, and those of no agent at the end', () => {
  const sessions = [{ id: 1 }, { id: 2, agentId: 'rev', agentName: 'Reviewer' }, { id: 3, agentId: 'doc', agentName: null }, { id: 4, agentId: 'rev', agentName: 'Old name' }, { id: 5, agentId: null }];
  assert.deepEqual(
    byAgent(sessions).map(({ agentId, name, sessions: of }) => [agentId, name, of.map(({ id }) => id)]),
    [
      ['rev', 'Reviewer', [2, 4]],
      ['doc', 'Agent', [3]],
      [null, 'No agent', [1, 5]],
    ],
  );
  assert.deepEqual(byAgent([]), []);
});

test('the number of the projects without sessions says what it counts and what pressing it does', () => {
  assert.equal(emptyWords(1, true), '1 project without sessions: shown, click to hide them');
  assert.equal(emptyWords(3, false, 'tap'), '3 projects without sessions: hidden, tap to show them');
});
