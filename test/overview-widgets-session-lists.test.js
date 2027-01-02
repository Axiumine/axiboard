// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the lists of sessions (shared/src/overview/widgets/session-lists.ts): the tracks, the latest, those to
// read, those set aside, the squads, and what sessions changed in Axiboard.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { DAY, HOUR, MINUTE, NOW, openSession, rowsOf, viewIn, wrongStates } = require('../testing/overview-rig');

const listed = (sessionId, rest = {}) => ({ sessionId, title: `Session ${sessionId}`, at: NOW - HOUR, track: null, ...rest });
const member = (sessionId, depth, rest = {}) => ({ sessionId, title: `Session ${sessionId}`, name: null, depth, at: null, ...rest });
const treeOf = (rest = {}) => ({ total: 0, archived: 0, tracks: 0, recent: [], squads: [], squadsTotal: 0, membersTotal: 0, ...rest });
const change = (id, rest = {}) => ({ id, sessionId: 'a', title: 'Session a', at: NOW - MINUTE, what: 'Added a todo: buy milk', canUndo: false, isUndone: false, ...rest });
const openIt = (id) => ({ op: 'open-session', id });
const NO_SESSIONS = { state: 'empty', text: 'No sessions yet', act: { label: 'New session', action: { op: 'new-session' } } };

test('all of them say when they are being read, off or failed', () => {
  const sessions = { sessions: [] };
  assert.deepEqual(wrongStates('tracks', { tree: treeOf({ total: 1 }) }), []);
  assert.deepEqual(wrongStates('recent', { tree: treeOf({ total: 1, recent: [listed('a')] }), sessions }), []);
  assert.deepEqual(wrongStates('squads', { tree: treeOf({ squads: [member('a', 0)], squadsTotal: 1, membersTotal: 1 }), sessions }), []);
  assert.deepEqual(wrongStates('unread', { marks: { unread: [{ sessionId: 'a', title: 'A', finishedAt: NOW, said: null }] } }), []);
  assert.deepEqual(wrongStates('later', { later: { sessions: [{ sessionId: 'a', title: 'A', until: NOW + DAY, note: '' }] } }), []);
  assert.deepEqual(wrongStates('changed', { changes: { changes: [change(1)], hasMore: false } }), []);
});

test('with nothing to show each says so, and offers a session where there is none', () => {
  const values = { tree: treeOf(), sessions: { sessions: [] }, marks: { unread: [] }, later: { sessions: [] }, changes: { changes: [], hasMore: false } };
  assert.deepEqual(viewIn('tracks', values), NO_SESSIONS);
  assert.deepEqual(viewIn('recent', values), NO_SESSIONS);
  for (const [id, text] of [
    ['unread', 'Nothing new to read'],
    ['later', 'Nothing set aside'],
    ['squads', 'No squads'],
    ['changed', 'Nothing changed lately'],
  ]) {
    assert.deepEqual(viewIn(id, values), { state: 'empty', text });
  }
});

test('the tracks are counted beside their sessions', () => {
  const countOf = (rest) => viewIn('tracks', { tree: treeOf(rest) }).count;
  assert.deepEqual([countOf({ tracks: 2, total: 5 }), countOf({ total: 1 }), countOf({ tracks: 1 })], ['2 tracks · 5 sessions', '1 session', '1 track · 0 sessions']);
});

test('a session of the latest says how it is now, and nothing when it does not run', () => {
  const states = [
    ['asks', openSession('asks', { busy: true }, { asks: true }), { state: 'needs you', tone: 'warn' }],
    ['quiet', openSession('quiet', { busy: true, quiet: { workingSince: NOW, since: NOW } }), { state: 'quiet', tone: 'warn' }],
    ['busy', openSession('busy', { busy: true }), { state: 'working', tone: 'busy' }],
    ['sub', openSession('sub', { subagents: true }), { state: 'working', tone: 'busy' }],
    ['open', openSession('open'), { state: 'open', tone: 'neutral' }],
    ['awaits', openSession('awaits', { awaiting: { since: NOW, until: NOW, for: [] } }), { state: 'awaiting', tone: 'neutral' }],
    ['awaits-at-work', openSession('awaits-at-work', { busy: true, awaiting: { since: NOW, until: NOW, for: [] } }), { state: 'working', tone: 'busy' }],
    ['ended', openSession('ended', { exited: true }), {}],
  ];
  const view = viewIn('recent', {
    tree: treeOf({ total: 40, recent: [...states.map(([id]) => listed(id)), listed('closed', { title: '', at: null, track: 'Checkout' })] }),
    sessions: { sessions: states.map(([, one]) => one) },
  });
  assert.deepEqual(rowsOf(view), [...states.map(([id, , now]) => ({ key: id, icon: 'session', text: `Session ${id}`, meta: '1h', open: openIt(id), ...now })), { key: 'closed', icon: 'session', text: 'New session', detail: 'Checkout', open: openIt('closed') }]);
  assert.deepEqual([view.count, view.total], ['40 sessions', 40]);
});

test('a session to read tells how its last message begins', () => {
  const view = viewIn('unread', {
    marks: {
      unread: [
        { sessionId: 'a', title: 'A', finishedAt: NOW - 5 * MINUTE, said: 'All the tests pass.' },
        { sessionId: 'b', title: '', finishedAt: null, said: null },
      ],
    },
  });
  assert.deepEqual(view, {
    state: 'ready',
    count: '2 sessions',
    body: {
      kind: 'rows',
      rows: [
        { key: 'a', icon: 'check', tone: 'good', text: 'A', detail: 'All the tests pass.', lines: 5, meta: '5m', open: openIt('a') },
        { key: 'b', icon: 'check', tone: 'good', text: 'New session', open: openIt('b') },
      ],
    },
  });
});

test('a session set aside says when it is back, and can be brought back; one whose time has come is back already', () => {
  const sessions = [
    { sessionId: 'a', title: 'A', until: NOW + DAY, note: 'after the release' },
    { sessionId: 'b', title: '', until: NOW + HOUR, note: '' },
    { sessionId: 'c', title: 'C', until: NOW, note: '' },
  ];
  const back = (id) => [{ label: 'Bring back', action: { op: 'bring-back', id } }];
  assert.deepEqual(viewIn('later', { later: { sessions } }), {
    state: 'ready',
    count: '2 set aside',
    body: {
      kind: 'rows',
      rows: [
        { key: 'a', icon: 'clock', text: 'A', detail: 'back tomorrow 14:05 · after the release', open: openIt('a'), buttons: back('a') },
        { key: 'b', icon: 'clock', text: 'New session', detail: 'back 15:05', open: openIt('b'), buttons: back('b') },
      ],
    },
  });
  assert.deepEqual(viewIn('later', { later: { sessions: sessions.slice(2) } }), { state: 'empty', text: 'Nothing set aside' });
});

test('a squad stands under who started it, no deeper than there is room for a name', () => {
  const view = viewIn('squads', {
    tree: treeOf({ squadsTotal: 12, membersTotal: 90, squads: [member('lead', 0, { name: 'lead', startedBy: 'client:notes', at: NOW - MINUTE }), member('a', 1, { name: 'tests' }), member('b', 7, { name: 'Session b' }), member('c', 2, { title: '' })] }),
    sessions: { sessions: [openSession('a', { busy: true })] },
  });
  assert.deepEqual(rowsOf(view), [
    { key: 'lead', icon: 'tree', text: 'Session lead', detail: 'lead · started by client:notes', lines: 1, meta: '1m', open: openIt('lead') },
    { key: 'a', icon: 'session', text: 'Session a', indent: 1, detail: 'tests', lines: 1, state: 'working', tone: 'busy', open: openIt('a') },
    { key: 'b', icon: 'session', text: 'Session b', indent: 4, open: openIt('b') },
    { key: 'c', icon: 'session', text: 'New session', indent: 2, open: openIt('c') },
  ]);
  assert.deepEqual([view.count, view.total], ['12 squads', 90]);
});

test('a change says who made it, and can be undone after a question', () => {
  const row = { key: '1', icon: 'tool', text: 'Added a todo: buy milk', detail: 'by Session a', lines: 1, meta: '1m', open: openIt('a') };
  for (const [rest, says] of [
    [{}, row],
    [{ title: '' }, { ...row, detail: 'by a session' }],
    [{ isUndone: true }, { ...row, state: 'undone' }],
    [{ canUndo: true }, { ...row, buttons: [{ label: 'Undo', action: { op: 'undo-change', sessionId: 'a', changeId: 1 }, confirm: 'Undo this change?\n\nAdded a todo: buy milk' }] }],
  ])
    assert.deepEqual(rowsOf(viewIn('changed', { changes: { changes: [change(1, rest)], hasMore: false } })), [says]);
  // An app outside Axiboard has no session to open.
  assert.equal(rowsOf(viewIn('changed', { changes: { changes: [change(1, { sessionId: 'client:notes' })], hasMore: false } }))[0].open, undefined);
});

test('that there are more changes than those read is said, and not how many', () => {
  const { total, isLeast } = viewIn('changed', { changes: { changes: [change(2), change(1)], hasMore: true } });
  assert.deepEqual([total, isLeast], [3, true]);
  assert.equal(viewIn('changed', { changes: { changes: [change(1)], hasMore: false } }).total, undefined);
});
