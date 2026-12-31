// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// one-list.ts: what the one list of projects and sessions shows, and where the projects without sessions go.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { LIST_VIEWS, listChoice, emptyLast } = require('../shared/src/one-list');

test('the list starts by project with every project in it, and keeps what was chosen', () => {
  const first = { view: 'projects', showsEmpty: true };
  for (const saved of [undefined, null, 'sessions', 3, {}, { view: 'other', showsEmpty: 'no' }]) assert.deepEqual(listChoice(saved), first);
  assert.deepEqual(listChoice({ view: 'sessions', showsEmpty: false }), { view: 'sessions', showsEmpty: false });
  assert.deepEqual(
    LIST_VIEWS.map(([view]) => view),
    ['projects', 'sessions'],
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
