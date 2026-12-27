// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The activity in the database (src/main/activity/store.ts): the cursors of the
// transcripts, what is written for each event, what a project turned off, and
// the reviews.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { activityDb, at, call, commit, plain, result, usage } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { ActivityStore, dayOf, isActivityUse } = require(paths.file('src/main/activity/store'));

const rows = (database, sql) => plain(database.prepare(sql).all());

test('the tables are made once, whatever the number of stores', () => {
  const { database, store } = activityDb();
  assert.deepEqual(new ActivityStore(database).stamps(), new Map());
  assert.deepEqual(store.stamps(), new Map());
  assert.deepEqual(store.turnedOff(), new Map());
  assert.deepEqual(store.reviews('p'), []);
});

test('a day is the one where the user is', () => {
  assert.equal(dayOf('2026-12-01T10:00:00.000Z'), '2026-12-01');
  assert.equal(dayOf('2026-03-05T23:59:59.000Z'), '2026-03-05');
  assert.equal(isActivityUse('cost'), true);
  assert.equal(isActivityUse('nope'), false);
  assert.equal(isActivityUse(5), false);
});

test('a transcript is opened at the start, and again at where the last read ended', () => {
  const { store } = activityDb();
  const whose = { sessionId: 's1', agent: null, head: 'h1', size: 100 };
  const first = store.open('/t/a.jsonl', whose);
  assert.equal(first.offset, 0);
  assert.equal(first.state, 'null');
  store.commit({ ...first, offset: 60, stamp: '100:1', state: '{"x":1}' }, { sessionId: 's1', cli: 'claude', projectPath: null, title: null }, []);
  const again = store.open('/t/a.jsonl', whose);
  assert.equal(again.id, first.id);
  assert.equal(again.offset, 60);
  assert.equal(again.state, '{"x":1}');
  assert.deepEqual(store.stamps(), new Map([['/t/a.jsonl', '100:1']]));
});

test('a transcript that changed its start, or shrank, is another file: what was read of it goes', () => {
  const { database, store } = activityDb();
  const first = commit(store, { sessionId: 's1', path: '/t/a.jsonl', head: 'old' }, [call('c1', at(1), 'Bash', 'ls'), usage(at(1), 'claude-opus-4-5', { output: 5 })]);
  assert.equal(rows(database, 'SELECT * FROM activity_actions').length, 1);
  const replaced = store.open('/t/a.jsonl', { sessionId: 's1', agent: null, head: 'new', size: 1_000_000 });
  assert.equal(replaced.head, 'new');
  assert.equal(first.head, 'old');
  assert.equal(replaced.offset, 0);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_actions'), []);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_usage'), []);
  commit(store, { sessionId: 's1', path: '/t/a.jsonl', head: 'new' }, [call('c2', at(2), 'Bash', 'pwd')]);
  const shrunk = store.open('/t/a.jsonl', { sessionId: 's1', agent: null, head: 'new', size: 3 });
  assert.equal(shrunk.offset, 0);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_actions'), []);
});

test('a call, its result and the time between them are one action', () => {
  const { database, store } = activityDb();
  commit(store, {}, [
    call('c1', at(1, 10, 0, 0), 'Bash', 'ls'),
    result('c1', at(1, 10, 0, 2), 'error'),
    call('c2', at(1, 10, 1), 'Read', '/Users/demo/a.ts'),
    result('c2', at(1, 10, 1, 5), 'ok', 1234),
    call('c3', at(1, 10, 2), 'Edit', '/Users/demo/b.ts'),
    result('c3', at(1, 10, 1), 'stopped'),
    call('c4', at(1, 10, 3), 'Grep', 'x'),
    result('nobody', at(1, 10, 3), 'ok'),
  ]);
  const actions = rows(database, 'SELECT callId, tool, target, state, durationMs, gist FROM activity_actions ORDER BY id');
  assert.deepEqual(actions, [
    { callId: 'c1', tool: 'Bash', target: 'ls', state: 'error', durationMs: 2000, gist: 'ls' },
    { callId: 'c2', tool: 'Read', target: '/Users/demo/a.ts', state: 'ok', durationMs: 1234, gist: null },
    { callId: 'c3', tool: 'Edit', target: '/Users/demo/b.ts', state: 'stopped', durationMs: 0, gist: null },
    { callId: 'c4', tool: 'Grep', target: 'x', state: 'open', durationMs: null, gist: null },
  ]);
});

test('a result that comes in a later part ends the call of an earlier one', () => {
  const { database, store } = activityDb();
  commit(store, { path: '/t/a.jsonl' }, [call('c1', at(1, 10, 0, 0), 'Bash', 'sleep 1')]);
  commit(store, { path: '/t/a.jsonl' }, [result('c1', at(1, 10, 0, 7))]);
  assert.deepEqual(rows(database, 'SELECT state, durationMs FROM activity_actions'), [{ state: 'ok', durationMs: 7000 }]);
});

test('a call aimed at several files is an action for each; a command has its gist', () => {
  const { database, store } = activityDb();
  commit(store, {}, [call('p', at(1), 'Edit', ['a.ts', 'b.ts']), call('b', at(1), 'Bash', 'cd /x && npm test 2>&1 | tail -5')]);
  assert.deepEqual(rows(database, 'SELECT tool, target, gist FROM activity_actions ORDER BY id'), [
    { tool: 'Edit', target: 'a.ts', gist: null },
    { tool: 'Edit', target: 'b.ts', gist: null },
    { tool: 'Bash', target: 'cd /x && npm test 2>&1 | tail -5', gist: 'npm test' },
  ]);
});

test('the session is the span of what was read of it, and says what it ran in', () => {
  const { database, store } = activityDb();
  commit(store, { sessionId: 's1', path: '/t/a.jsonl', title: 'First', projectPath: '/Users/demo/app' }, [call('a', at(2), 'Bash', 'ls'), call('b', at(1), 'Bash', 'pwd')]);
  commit(store, { sessionId: 's1', path: '/t/b.jsonl', agent: 'x', title: 'Renamed', cli: 'codex', projectPath: null }, [call('c', at(5), 'Bash', 'id')]);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_sessions'), [{ sessionId: 's1', cli: 'codex', projectPath: null, title: 'Renamed', startedAt: at(1), endedAt: at(5) }]);
  commit(store, { sessionId: 's2', path: '/t/c.jsonl' }, []);
  assert.equal(rows(database, 'SELECT * FROM activity_sessions').length, 1);
});

test('tokens are added by file, model and day, with the price of the model', () => {
  const { database, store } = activityDb();
  commit(store, {}, [
    usage(at(1), 'claude-opus-4-5', { input: 1_000_000, cacheWrite: 1_000_000, cacheWriteLong: 1_000_000 }),
    usage(at(1, 12), 'claude-opus-4-5', { output: 1_000_000, cacheRead: 1_000_000 }),
    { ...usage(at(1), 'claude-fable-5-2', { input: 1_000_000 }), fast: true },
    usage(at(1), 'made-up-model', { input: 7 }),
    usage(at(1), 'made-up-model', { input: 3 }),
    usage(at(1), 'with-its-own', { input: 3 }, { costUsd: 0.5 }),
    usage(at(2), 'claude-opus-4-5', { input: 1 }, { responses: 0 }),
  ]);
  const used = rows(database, 'SELECT model, day, input, output, cacheRead, cacheWrite, responses, costUsd FROM activity_usage ORDER BY model, day');
  assert.deepEqual(used, [
    { model: 'claude-fable-5-2', day: '2026-12-01', input: 1_000_000, output: 0, cacheRead: 0, cacheWrite: 0, responses: 1, costUsd: 16 },
    { model: 'claude-opus-4-5', day: '2026-12-01', input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 2_000_000, responses: 2, costUsd: 5 + 6.25 + 10 + 25 + 0.5 },
    { model: 'claude-opus-4-5', day: '2026-12-02', input: 1, output: 0, cacheRead: 0, cacheWrite: 0, responses: 0, costUsd: 0.000005 },
    { model: 'made-up-model', day: '2026-12-01', input: 10, output: 0, cacheRead: 0, cacheWrite: 0, responses: 2, costUsd: null },
    { model: 'with-its-own', day: '2026-12-01', input: 3, output: 0, cacheRead: 0, cacheWrite: 0, responses: 1, costUsd: 0.5 },
  ]);
});

test('what was forgotten while it was read is not written, and nothing of that part stays', () => {
  const { database, store } = activityDb();
  const cursor = commit(store, { sessionId: 's1' }, [call('a', at(1), 'Bash', 'ls')]);
  store.forget(['s1']);
  assert.throws(() => store.commit({ ...cursor, offset: 50, stamp: 's', state: 'null' }, { sessionId: 's1', cli: 'claude', projectPath: null, title: null }, [call('b', at(2), 'Bash', 'pwd')]), /forgotten/);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_actions'), []);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_sessions'), []);
});

test('forgetting some sessions deletes their files, actions, tokens and the session itself, and no other', () => {
  const { database, store } = activityDb();
  commit(store, { sessionId: 's1', path: '/t/1.jsonl' }, [call('a', at(1), 'Bash', 'ls'), usage(at(1), 'claude-opus-4-5', { input: 1 })]);
  commit(store, { sessionId: 's1', path: '/t/1-sub.jsonl', agent: 'sub' }, [call('b', at(1), 'Bash', 'ls')]);
  commit(store, { sessionId: 's2', path: '/t/2.jsonl' }, [call('c', at(1), 'Bash', 'ls')]);
  commit(store, { sessionId: 's3', path: '/t/3.jsonl' }, [call('d', at(1), 'Bash', 'ls')]);
  store.forget(['s1', 's2']);
  assert.deepEqual(rows(database, 'SELECT sessionId FROM activity_actions'), [{ sessionId: 's3' }]);
  assert.deepEqual(rows(database, 'SELECT path FROM activity_files'), [{ path: '/t/3.jsonl' }]);
  assert.deepEqual(rows(database, 'SELECT * FROM activity_usage'), []);
  assert.deepEqual(rows(database, 'SELECT sessionId FROM activity_sessions'), [{ sessionId: 's3' }]);
  store.forget([]);
  assert.equal(rows(database, 'SELECT * FROM activity_actions').length, 1);
});

test('the session a subagent was read under is known by its id', () => {
  const { store } = activityDb();
  commit(store, { sessionId: 's1', path: '/t/sub.jsonl', agent: 'agent-7' }, []);
  assert.equal(store.sessionOfAgent('agent-7'), 's1');
  assert.equal(store.sessionOfAgent('nobody'), null);
});

test('everything is on until a project turns it off, and what it turned off is its own', () => {
  const { store } = activityDb();
  assert.deepEqual(store.settings('p1'), { index: true, cost: true, output: true, view: true, review: true, memory: false });
  store.saveSetting('p1', 'cost', 'off');
  store.saveSetting('p1', 'cost', 'off');
  store.saveSetting('p1', 'review', 'off');
  store.saveSetting('p2', 'index', 'off');
  assert.deepEqual(store.settings('p1'), { index: true, cost: false, output: true, view: true, review: false, memory: false });
  assert.deepEqual(store.settings('p2'), { index: false, cost: true, output: true, view: true, review: true, memory: false });
  assert.deepEqual(
    store.turnedOff(),
    new Map([
      ['p1', new Set(['cost', 'review'])],
      ['p2', new Set(['index'])],
    ]),
  );
  store.saveSetting('p1', 'cost', 'on');
  assert.equal(store.settings('p1').cost, true);
});

test('the memory updates are off until a project turns them on, and each project has its own', () => {
  const { store } = activityDb();
  assert.equal(store.settings('p1').memory, false);
  store.saveSetting('p1', 'memory', 'on');
  store.saveSetting('p1', 'memory', 'on');
  assert.equal(store.settings('p1').memory, true);
  assert.equal(store.settings('p2').memory, false);
  assert.equal(store.settings('p1').index, true);
  store.saveSetting('p1', 'memory', 'off');
  assert.equal(store.settings('p1').memory, false);
  assert.deepEqual(store.turnedOff(), new Map());
});

test("a review is kept with what it was given to read, newest first, and follows its session's new id", () => {
  const { store } = activityDb();
  const review = (id, sessionId, time, sessionIds) => ({ id, projectId: 'p', sessionId, at: time, scope: { sessionIds, until: time } });
  store.addReview(review('r1', 'tmp-1', at(1), ['a', 'b']));
  store.addReview(review('r2', 'tmp-1', at(3), ['c']));
  store.addReview({ ...review('r3', 'other', at(2), ['z']), projectId: 'q' });
  assert.deepEqual(
    store.reviews('p').map(({ id }) => id),
    ['r2', 'r1'],
  );
  assert.deepEqual(store.reviews('p')[1].scope, { sessionIds: ['a', 'b'], until: at(1) });
  assert.deepEqual(store.reviewed('tmp-1').sort(), ['a', 'b', 'c']);
  assert.deepEqual(store.reviewed('nobody'), []);
  store.rekeyReview('tmp-1', 'real-1');
  assert.deepEqual(store.reviewed('tmp-1'), []);
  assert.deepEqual(store.reviewed('real-1').sort(), ['a', 'b', 'c']);
});

test('a correction of an answer is paid as the part of the whole answer it is', () => {
  const { database, store } = activityDb();
  const before = { input: 90_000, output: 0, cacheRead: 0, cacheWrite: 0, cacheWriteLong: 0 };
  // 90,000 tokens at the short rate, then 20,000 more: the whole answer is over the 100,000 of the long one.
  commit(store, {}, [usage(at(1), 'claude-haiku-5-5', before), usage(at(1), 'claude-haiku-5-5', { input: 20_000 }, { responses: 0, before })]);
  const [{ costUsd, input, responses }] = rows(database, 'SELECT * FROM activity_usage');
  assert.deepEqual([input, responses], [110_000, 1]);
  assert.ok(Math.abs(costUsd - 0.055) < 1e-9, String(costUsd));
  commit(store, { sessionId: 's2' }, [usage(at(1), 'made-up-model', { input: 1 }, { responses: 0, before })]);
  assert.equal(rows(database, "SELECT costUsd FROM activity_usage WHERE sessionId = 's2'")[0].costUsd, null);
});

test('the tokens of an answer that is a copy of another transcript of the session are counted once', () => {
  const { database, store } = activityDb();
  const answer = (id, minute) => [usage(at(1, 10, minute), 'claude-opus-4-5', { output: 10 }, { answer: id }), { ...call(`call-${id}`, at(1, 10, minute), 'Bash', id), answer: id }, usage(at(1, 10, minute), 'claude-opus-4-5', { output: 5 }, { answer: id, responses: 0 })];
  commit(store, { path: '/t/a.jsonl', agent: 'a' }, [...answer('m1', 1), ...answer('m2', 2)]);
  commit(store, { path: '/t/b.jsonl', agent: 'b' }, [...answer('m1', 1), ...answer('m2', 2), ...answer('m3', 3)]);
  // Another session with the same call is another matter: a fork is told by its reader.
  commit(store, { path: '/t/c.jsonl', sessionId: 's2' }, answer('m1', 1));
  assert.deepEqual(rows(database, 'SELECT sessionId, SUM(output) AS output, SUM(responses) AS responses FROM activity_usage GROUP BY sessionId ORDER BY sessionId'), [
    { sessionId: 's1', output: 45, responses: 3 },
    { sessionId: 's2', output: 15, responses: 1 },
  ]);
  assert.deepEqual(rows(database, "SELECT target FROM activity_actions WHERE sessionId = 's1' ORDER BY id"), [{ target: 'm1' }, { target: 'm2' }, { target: 'm3' }]);
});

const link = (sessionId, fromSessionId, projectId = 'p1') => ({ sessionId, fromSessionId, projectId, title: `Work of ${fromSessionId}`, at: at(1) });
const pairs = (store) => store.handoffs().map(({ sessionId, fromSessionId }) => `${sessionId}<${fromSessionId}`);

test('a session that continues another one may read it, and that one only', () => {
  const { database, store } = activityDb();
  assert.deepEqual(store.continuedFrom('new'), []);
  store.addHandoff(link('new', 'old'));
  store.addHandoff(link('newer', 'new'));
  assert.deepEqual(store.continuedFrom('new'), ['old']);
  assert.deepEqual(store.continuedFrom('newer'), ['new'], 'not what that one continued');
  assert.deepEqual(store.continuedFrom('old'), [], 'not the other way round');
  store.addHandoff({ ...link('new', 'old', null), title: 'Renamed' });
  assert.deepEqual(rows(database, "SELECT title, projectId FROM session_handoffs WHERE sessionId = 'new'"), [{ title: 'Renamed', projectId: null }]);
  assert.deepEqual(store.reviews('p1'), [], 'a link is no review');
});

test('a fork carries what its source continues', () => {
  const { store } = activityDb();
  store.addHandoff(link('new', 'old'));
  assert.equal(store.copyHandoffs('new', 'fork'), true);
  assert.equal(store.copyHandoffs('new', 'fork'), false, 'once');
  assert.equal(store.copyHandoffs('plain', 'other'), false);
  assert.deepEqual(pairs(store), ['new<old', 'fork<old']);
});

test('a link follows a session of either side that changes id, and stays under the old one', () => {
  const { store } = activityDb();
  store.addHandoff(link('new', 'old'));
  assert.equal(store.changeHandoffId('new', 'new-2'), true);
  assert.deepEqual(store.continuedFrom('new-2'), ['old']);
  assert.equal(store.changeHandoffId('old', 'old-2'), true);
  assert.deepEqual(store.continuedFrom('new-2'), ['old', 'old-2'], 'the newest id of the old one is the last');
  assert.deepEqual(store.continuedFrom('new'), ['old', 'old-2']);
  assert.equal(store.changeHandoffId('nobody', 'somebody'), false);
  assert.equal(store.changeHandoffId('old', 'old-2'), false, 'nothing new');
  assert.equal(pairs(store).length, 4);
});
