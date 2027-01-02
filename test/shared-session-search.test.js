// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/session-search.ts: a search's results by project, and what its "Stop" ends.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { projectSearchResults, runningAmong } = require('../shared/src/session-search.ts');
const { matcherOf } = require('../shared/src/list-search.ts');

const projects = [{ id: 'p1', name: 'Harbor' }, { id: 'p2', name: 'Notes' }, { id: 'p3' }];
const sessions = { p1: [{ sessionId: 'a' }, { sessionId: 'b' }], p2: [{ sessionId: 'c' }], p3: [{ sessionId: 'd' }] };
const asked = { matchIds: new Set(['c']), sessionsOf: (project) => sessions[project.id], isRunning: (id) => id === 'b' };
const ids = (results) => results.map(({ project, sessions: found }) => [project.id, found.map((s) => s.sessionId)]);

test('a project shows with the sessions that match, and with its running ones when its name does', () => {
  assert.deepEqual(ids(projectSearchResults(projects, { ...asked, matches: matcherOf(' harb ') })), [
    ['p1', ['b']],
    ['p2', ['c']],
  ]);
  assert.deepEqual(ids(projectSearchResults(projects, { ...asked, matches: matcherOf(7) })), [['p2', ['c']]]);
});

test('what is left out of the search is gone, a project found stays', () => {
  const out = { ...asked, matches: matcherOf('harb'), excludedProjects: new Set(['p2']), excludedSessions: new Set(['b']) };
  assert.deepEqual(ids(projectSearchResults(projects, out)), [['p1', []]]);
});

test('the running ones, once each', () => {
  const shown = [{ sessionId: 'b' }, { sessionId: 'a' }, { sessionId: 'b' }];
  assert.deepEqual(
    runningAmong(shown, (id) => id === 'b'),
    [{ sessionId: 'b' }],
  );
});
