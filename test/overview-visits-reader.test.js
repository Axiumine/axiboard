// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions that finished since the user was last in the project (src/main/overview/readers/visits.ts), from the marks and
// the visits in the database, and what goes with a project that is deleted (src/main/overview/forget.ts, remotes.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { NOW, PROJECT, readTools } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const { visitsReader } = require(paths.file('src/main/overview/readers/visits'));
const { SessionMarks, Visits } = require(paths.file('src/main/overview/visits'));
const { ChosenRemotes } = require(paths.file('src/main/overview/remotes'));
const { OverviewLayouts } = require(paths.file('src/main/overview/layouts'));
const { forgetOverview } = require(paths.file('src/main/overview/forget'));

const HOUR = 3_600_000;
const row = (id, hoursAgo, more = {}) => ({ id, title: `Session ${id}`, at: hoursAgo === null ? null : NOW - hoursAgo * HOUR, trackId: null, launchedBy: null, squadName: null, isArchived: false, ...more });

/** What the source gives with these rows, marks and live sessions; `since` is when the visit before this one ended. */
async function read(rows, { since = null, finished = {}, states = [], questions = [], diffs = [] } = {}) {
  const marks = new SessionMarks(memoryDatabase());
  for (const [id, hoursAgo] of Object.entries(finished)) marks.finished(id, NOW - hoursAgo * HOUR);
  const reader = visitsReader({ visits: { of: () => since }, marks, listed: () => rows, pendingDiffs: () => diffs, sessions: { idNow: (id) => (id === 'old-id' ? 'renamed' : id) } });
  const { tools } = readTools({ answers: { 'get-confirmations': () => [], 'get-open-questions': () => questions, 'get-session-states': () => states } });
  return (await reader.read(PROJECT, tools)).value;
}
const idsOf = ({ finished }) => finished.map(({ sessionId }) => sessionId);

test('during the first visit the last 24 hours count, and after it all that finished since the one before', async () => {
  const rows = [row('a', 1), row('b', 23), row('c', 24), row('d', 100)];
  const first = await read(rows);
  assert.deepEqual([first.sinceAt, idsOf(first)], [null, ['a', 'b']]);
  assert.deepEqual(first.finished[0], { sessionId: 'a', title: 'Session a', at: NOW - HOUR });
  const later = await read(rows, { since: NOW - 50 * HOUR });
  assert.deepEqual([later.sinceAt, idsOf(later)], [NOW - 50 * HOUR, ['a', 'b', 'c']]);
  assert.deepEqual(idsOf(await read(rows, { since: NOW - HOUR })), [], 'one that finished at that very time was seen');
});

test('it finished when its mark says so, or at its last message when that came later or there is no mark', async () => {
  const value = await read([row('a', 30), row('b', 2), row('c', null), row('d', 3, { isOnlyTerminal: true })], { finished: { a: 5, b: 6, c: 7 } });
  assert.deepEqual(
    value.finished.map(({ sessionId, at }) => [sessionId, (NOW - at) / HOUR]),
    [
      ['b', 2],
      ['a', 5],
      ['c', 7],
    ],
  );
});

test('one that works again, that waits for the user or that is archived did not finish', async () => {
  const state = (sessionId, more) => ({ sessionId, busy: false, attention: false, exited: false, starting: false, subagents: false, ...more });
  const rows = ['busy', 'agents', 'idle', 'over', 'asks', 'question', 'diff', 'renamed', 'archived'].map((id) => row(id, 1, { isArchived: id === 'archived' }));
  const value = await read(rows, {
    states: [state('busy', { busy: true }), state('agents', { subagents: true }), state('idle'), state('over', { busy: true, exited: true }), state('asks', { attention: true })],
    questions: [
      { sessionId: 'question', callId: 'q', text: 'Which?', more: 0, at: NOW },
      { sessionId: 'old-id', callId: 'r', text: 'And here?', more: 0, at: NOW },
    ],
    diffs: [{ sessionId: 'diff', diffId: 'd', openedAt: NOW }],
  });
  assert.deepEqual(idsOf(value).toSorted(), ['idle', 'over']);
});

test('the fifty latest are given', async () => {
  const value = await read(Array.from({ length: 60 }, (_, index) => row(`s${index}`, (60 - index) / 10)));
  assert.equal(value.finished.length, 50);
  assert.equal(value.finished[0].sessionId, 's59');
});

const choice = (projectId, path, remote, service = 'github') => ({ projectId, service, path, remote });

test('a chosen remote is of a project, a service and a folder, and one of before the database never takes the place of another', () => {
  const remotes = new ChosenRemotes(memoryDatabase());
  assert.equal(remotes.choose(choice('p1', '/w/app', 'upstream')), true);
  assert.equal(remotes.choose(choice('p1', '/w/app', 'upstream')), false, 'the same again changes nothing');
  assert.equal(remotes.choose(choice('p1', '/w/app', 'fork'), { isOld: true }), false);
  assert.equal(remotes.choose(choice('p1', '/w/docs', 'fork'), { isOld: true }), true);
  assert.equal(remotes.choose(choice('p2', '/w/app', 'other', 'gitlab')), true);
  assert.deepEqual([remotes.of('p1', 'github', '/w/app'), remotes.of('p1', 'gitlab', '/w/app'), remotes.of('p1', 'github', '/w/docs')], ['upstream', null, 'fork']);
  assert.equal(remotes.choose(choice('p1', '/w/app', 'origin')), true);
  assert.deepEqual(
    remotes.list('p1').map(({ path, remote }) => [path, remote]),
    [
      ['/w/app', 'origin'],
      ['/w/docs', 'fork'],
    ],
  );
  assert.equal(remotes.list().length, 3);
});

test('what the Overview keeps of a project goes with it, and the others keep theirs', () => {
  const database = memoryDatabase();
  const [layouts, visits, marks, remotes] = [new OverviewLayouts(database), new Visits(database), new SessionMarks(database), new ChosenRemotes(database)];
  for (const id of ['p1', 'p2']) {
    visits.see(id, true, NOW);
    remotes.choose(choice(id, '/w/app', 'upstream'));
    marks.finished(`session-of-${id}`, NOW);
    database.prepare('INSERT INTO overview_layouts (projectId, layout, revision, modified) VALUES (?, ?, 1, ?)').run(id, '[]', '2026-12-16');
  }
  forgetOverview(database, 'p1', ['session-of-p1']);
  assert.deepEqual(
    remotes.list().map(({ projectId }) => projectId),
    ['p2'],
  );
  assert.deepEqual([...marks.of(new Set(['session-of-p1', 'session-of-p2'])).keys()], ['session-of-p2']);
  const left = (table) =>
    database
      .prepare(`SELECT projectId FROM ${table}`)
      .all()
      .map(({ projectId }) => projectId);
  assert.deepEqual([left('overview_layouts'), left('project_visits')], [['p2'], ['p2']]);
  layouts.forget('p2');
  assert.deepEqual(left('overview_layouts'), []);
});
