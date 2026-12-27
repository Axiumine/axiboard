// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app keeps of a project's sessions, running or not, for its Overview (src/main/overview/listed-sessions.ts,
// readers/session-lists.ts): the lists as the sidebar has them, the squads, the pull requests, what is set aside, the changes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { createListedSessions } = main('overview/listed-sessions');
const { changesReader, laterReader, sessionPullsReader, treeReader } = main('overview/readers/session-lists');

const ROOT = path.join(os.tmpdir(), 'axiboard-ov-none', 'one');
const HIDDEN = path.join(ROOT, 'hidden');
const DAY = Date.UTC(2026, 11, 24);

test('the lists of a project: on disk and only in a terminal, without what the lists leave out', () => {
  let global = { hiddenProjects: [HIDDEN], disabledHarnesses: ['codex'] };
  const cached = [
    { sessionId: 'a', projectPath: ROOT, runtime: null, modified: '2026-12-24T00:00:00.000Z', summary: 'First words' },
    { sessionId: 'b', projectPath: ROOT, runtime: 'opencode', modified: null },
    { sessionId: 'hidden', projectPath: HIDDEN, modified: DAY },
    { sessionId: 'off', projectPath: ROOT, runtime: 'codex' },
    { sessionId: 'none', projectPath: null },
    { sessionId: 'other', projectPath: path.dirname(ROOT), modified: 'no date' },
  ];
  const metas = new Map([
    ['a', { trackId: 't1', launchedBy: 'b', squadName: 'Tests', archived: 1 }],
    ['new', { trackId: 't2' }],
    ['kept', { launchedBy: 'user:phone' }],
  ]);
  const live = [
    { id: 'a', session: {} },
    { id: 'new', session: { _openedAt: DAY + 5, trackId: 't3' } },
    { id: 'kept', session: {} },
    { id: 'shell', session: { isPlainTerminal: true } },
    { id: 'ended', session: { exited: true } },
  ];
  const listed = createListedSessions({
    db: { listProjects: () => [{ id: 'p1', root: ROOT }], getAllMeta: () => metas, getMeta: (id) => metas.get(id) ?? null, getAllCached: () => cached, getSetting: () => global },
    sessions: { openIn: () => live, titleOf: (id) => (id === 'new' ? 'Just begun' : '') },
  });
  const plain = { trackId: null, launchedBy: null, squadName: null, isArchived: false };
  assert.deepEqual(listed('p1'), [
    { id: 'a', title: 'First words', at: DAY, trackId: 't1', launchedBy: 'b', squadName: 'Tests', isArchived: true },
    { id: 'b', title: '', at: null, ...plain },
    { id: 'new', title: 'Just begun', at: DAY + 5, ...plain, trackId: 't3', isOnlyTerminal: true },
    { id: 'kept', title: '', at: null, ...plain, isOnlyTerminal: true },
    { id: 'shell', title: 'Terminal', at: null, ...plain, isOnlyTerminal: true },
  ]);
  global = null;
  assert.deepEqual(
    listed('p1')
      .slice(0, 4)
      .map(({ id }) => id),
    ['a', 'b', 'hidden', 'off'],
  );
  global = { hiddenProjects: 'damaged' };
  assert.equal(
    listed('p1').some(({ id }) => id === 'hidden'),
    true,
  );
});

const row = (id, about = {}) => ({ id, title: `T ${id}`, at: null, trackId: null, launchedBy: null, squadName: null, isArchived: false, ...about });

test('the tree: the latest first with their tracks, the squads with who started them, and no archived one', async () => {
  const rows = [row('empty'), row('a', { at: 1, trackId: 't1' }), row('b', { at: 3, trackId: 'gone' }), row('head', { launchedBy: 'far', squadName: 'Head' }), row('member', { at: 2, launchedBy: 'head' }), row('lost', { launchedBy: 'nobody' }), row('put-away', { isArchived: true, at: 9 })];
  const { value } = await treeReader({
    listed: () => rows,
    tracksOf: () => [
      { id: 't1', name: 'Work' },
      { id: 't2', name: 'Ideas' },
    ],
    titleOf: (id) => (id === 'far' ? 'The boss' : ''),
  }).read({ id: 'p1' });
  assert.deepEqual([value.total, value.archived, value.tracks, value.squadsTotal, value.membersTotal], [6, 1, 2, 2, 3]);
  assert.deepEqual(
    value.recent.map(({ sessionId, track }) => [sessionId, track]),
    [
      ['b', null],
      ['member', null],
      ['a', 'Work'],
      ['empty', null],
      ['head', null],
      ['lost', null],
    ],
  );
  assert.deepEqual(value.squads, [
    { sessionId: 'head', title: 'T head', name: 'Head', at: null, depth: 0, startedBy: 'The boss' },
    { sessionId: 'member', title: 'T member', name: null, at: 2, depth: 1 },
    { sessionId: 'lost', title: 'T lost', name: null, at: null, depth: 0 },
  ]);
  const own = (await treeReader({ listed: () => [row('mine'), row('child', { launchedBy: 'mine' })], tracksOf: () => [], titleOf: () => '' }).read({ id: 'p1' })).value;
  assert.deepEqual(
    own.squads.map(({ sessionId, depth, startedBy }) => [sessionId, depth, startedBy]),
    [
      ['mine', 0, undefined],
      ['child', 1, undefined],
    ],
    'one the user started',
  );
  const many = Array.from({ length: 70 }, (_, i) => row(`m${i}`, { launchedBy: 'client:gone' }));
  const large = (await treeReader({ listed: () => many, tracksOf: () => [], titleOf: () => '' }).read({ id: 'p1' })).value;
  assert.deepEqual([large.recent.length, large.squads.length, large.total, large.membersTotal], [60, 60, 70, 70]);
  assert.ok(large.squads[0].startedBy, 'an app outside Axiboard is named too');
});

const sessions = { among: (_id, ids) => new Set([...ids].filter((id) => id !== 'other')), titleOf: (id) => `T ${id}`, isArchived: (id) => id === 'archived' };

test("the pull requests of the sessions, and those set aside, are of the project's own, or say that they are turned off", async () => {
  const pulls = { s1: [{ number: 1 }], other: [{ number: 2 }], archived: [{ number: 3 }] };
  let isOn = true;
  const pullsOf = () => sessionPullsReader(sessions, () => isOn).read({ id: 'p1' }, { ask: async () => ({ bySession: pulls }) });
  assert.deepEqual(await pullsOf(), { value: { bySession: { s1: [{ number: 1 }] } } });
  isOn = false;
  assert.match((await pullsOf()).off, /Settings › Features/);
  const aside = { isOn: true, bySession: { s1: { until: '2026-12-26T00:00:00.000Z', note: 'After' }, s2: { until: '2026-12-25T00:00:00.000Z', note: '' }, other: { until: '', note: '' } } };
  const laterOf = () => laterReader(sessions).read({ id: 'p1' }, { ask: async () => aside });
  assert.deepEqual((await laterOf()).value.sessions, [
    { sessionId: 's2', title: 'T s2', until: DAY + 86_400_000, note: '' },
    { sessionId: 's1', title: 'T s1', until: DAY + 2 * 86_400_000, note: 'After' },
  ]);
  aside.isOn = false;
  assert.match((await laterOf()).off, /Settings › Features/);
});

test('what the sessions changed in Axiboard: sixty at most, in words, with what can be undone', async () => {
  const change = (id, about = {}) => ({ id, at: '2026-12-24T00:00:00.000Z', sessionId: 's1', op: 'rename', tool: 'update_sessions', targetType: 'session', targetId: 's2', targetProjectId: 'p1', projectId: 'p1', before: { name: 'A' }, after: { name: 'B' }, confirmed: false, undoneAt: null, ...about });
  const names = { session: (id) => `T ${id}`, project: () => 'One', track: () => null };
  const read = async (found) => (await changesReader({ changesAbout: () => found, names, titleOf: (id) => `T ${id}` }).read({ id: 'p1' })).value;
  const { changes, hasMore } = await read([change(3), change(2, { undoneAt: 'x' }), change(1, { confirmed: true })]);
  assert.deepEqual(
    changes.map(({ id, canUndo, isUndone, title }) => [id, canUndo, isUndone, title]),
    [
      [3, true, false, 'T s1'],
      [2, false, true, 'T s1'],
      [1, false, false, 'T s1'],
    ],
  );
  assert.ok(changes[0].what && !('before' in changes[0]));
  assert.equal(hasMore, false);
  assert.equal((await read([change(1, { sessionId: 'user:voice' })])).changes[0].title, 'Voice');
  const many = await read(Array.from({ length: 61 }, (_, i) => change(i)));
  assert.deepEqual([many.changes.length, many.hasMore], [60, true]);
});
