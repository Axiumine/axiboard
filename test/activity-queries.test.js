// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked of the activity in the database (src/main/activity/queries.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { activityDb, at, by, call, commit, plain, result, usage } = require('../testing/activity-rig');

/** Three sessions: s1 and s2 of a project, with a subagent in s1, and s3 apart. */
function world() {
  const db = activityDb();
  const { store } = db;
  commit(store, { sessionId: 's1', cli: 'claude', title: 'First', projectPath: '/Users/demo/app' }, [
    call('a1', at(1, 10), 'Bash', 'cd /x && npm test'),
    result('a1', at(1, 10, 0, 2), 'ok'),
    call('a2', at(1, 10, 5), 'Bash', 'npm test 2>&1 | tail -3'),
    result('a2', at(1, 10, 5, 9), 'error'),
    call('a3', at(1, 10, 6), 'Read', '/Users/demo/a.ts'),
    result('a3', at(1, 10, 6, 1), 'ok'),
    call('a4', at(2, 9), 'Edit', 'src/50%_done\\x.ts'),
    result('a4', at(2, 9), 'stopped'),
    usage(at(1, 10), 'claude-opus-4-5', { input: 1_000_000, output: 100 }, {}),
    usage(at(6, 10), 'claude-opus-4-5', { output: 1_000_000 }),
    usage(at(7, 10), 'unpriced-model', { input: 10 }),
  ]);
  commit(store, { sessionId: 's1', path: '/t/s1-sub.jsonl', agent: 'ag1', cli: 'claude', title: 'First', projectPath: '/Users/demo/app' }, [by('ag1', call('b1', at(1, 11), 'Bash', 'ls')), result('b1', at(1, 11, 0, 1), 'ok')]);
  commit(store, { sessionId: 's2', cli: 'codex', title: 'Second', projectPath: '/Users/demo/app' }, [call('c1', at(3, 8), 'Bash', 'npm test'), result('c1', at(3, 8, 0, 4), 'ok'), call('c2', at(3, 8, 1), 'mcp__docs__search', ''), result('c2', at(3, 8, 1, 1), 'error'), usage(at(3, 8), 'gpt-5.4', { input: 200_000 })]);
  commit(store, { sessionId: 's3', cli: 'claude', title: 'Apart', projectPath: '/Users/demo/other' }, [call('d1', at(4, 12), 'Bash', 'npm test'), usage(at(4, 12), 'claude-opus-4-5', { input: 1 })]);
  return db;
}

const mine = { sessionIds: ['s1', 's2'] };

test('the sessions that have something are listed with where they ran', () => {
  const { queries } = world();
  const sessions = plain(queries.sessions());
  assert.deepEqual(
    sessions.map(({ sessionId, cli, projectPath, title }) => [sessionId, cli, projectPath, title]),
    [
      ['s1', 'claude', '/Users/demo/app', 'First'],
      ['s2', 'codex', '/Users/demo/app', 'Second'],
      ['s3', 'claude', '/Users/demo/other', 'Apart'],
    ],
  );
});

test('totals: sessions, actions, errors and subagents, only of the sessions asked', () => {
  const { queries } = world();
  assert.deepEqual(plain(queries.totals(mine)), { sessions: 2, actions: 7, errors: 2, agents: 1 });
  assert.deepEqual(plain(queries.totals({ sessionIds: [] })), { sessions: 0, actions: 0, errors: 0, agents: 0 });
});

test('totals: from a time up to another, which is not included', () => {
  const { queries } = world();
  assert.equal(queries.totals({ ...mine, since: at(2, 9) }).actions, 3);
  assert.equal(queries.totals({ ...mine, until: at(2, 9) }).actions, 4);
  assert.equal(queries.totals({ ...mine, since: at(1, 10, 5), until: at(1, 10, 6) }).actions, 1);
});

test('tools: the most used first, with how often each failed', () => {
  const { queries } = world();
  assert.deepEqual(plain(queries.tools(mine)), [
    { tool: 'Bash', count: 4, errors: 1 },
    { tool: 'Edit', count: 1, errors: 0 },
    { tool: 'Read', count: 1, errors: 0 },
    { tool: 'mcp__docs__search', count: 1, errors: 1 },
  ]);
});

test('commands: the same command run more than once, with its gist, not a tool that is no command', () => {
  const { queries } = world();
  assert.deepEqual(plain(queries.commands(mine, 20)), [{ target: 'npm test', count: 3, errors: 1, sessions: 2 }]);
  assert.deepEqual(plain(queries.commands(mine, 0)), []);
});

test('usage: by model, with no cost for a model of which one answer has no price', () => {
  const { queries } = world();
  const usageOf = plain(queries.usage(mine));
  assert.deepEqual(
    usageOf.map(({ model, costUsd }) => [model, costUsd]),
    [
      ['claude-opus-4-5', 5 + 25.0025],
      ['gpt-5.4', 0.5],
      ['unpriced-model', null],
    ],
  );
  assert.deepEqual(usageOf[0], { model: 'claude-opus-4-5', input: 1_000_000, output: 1_000_100, cacheRead: 0, cacheWrite: 0, responses: 2, costUsd: 30.0025 });
  assert.deepEqual(
    plain(queries.usage({ ...mine, since: at(3) })).map(({ model }) => model),
    ['claude-opus-4-5', 'gpt-5.4', 'unpriced-model'],
  );
  assert.deepEqual(
    plain(queries.usage({ ...mine, until: at(2) })).map(({ model }) => model),
    ['claude-opus-4-5'],
  );
  // A range that ends at midnight has nothing of the day that begins then.
  const midnight = new Date(new Date(at(2)).setHours(0, 0, 0, 0)).toISOString();
  assert.deepEqual(queries.usage({ ...mine, until: midnight }).length, queries.usage({ ...mine, until: new Date(Date.parse(midnight) - 1).toISOString() }).length);
  assert.ok(queries.usage({ ...mine, until: midnight }).reduce((sum, { responses }) => sum + responses, 0) < queries.usage(mine).reduce((sum, { responses }) => sum + responses, 0));
});

test('usage: by session, the sessions that used something each with its models', () => {
  const { queries } = world();
  const bySession = queries.usageBySession(mine);
  assert.deepEqual([...bySession.keys()].sort(), ['s1', 's2']);
  assert.deepEqual(
    bySession
      .get('s1')
      .map(({ model }) => model)
      .sort(),
    ['claude-opus-4-5', 'unpriced-model'],
  );
  assert.equal(bySession.get('s2')[0].model, 'gpt-5.4');
  assert.equal('sessionId' in bySession.get('s1')[0], false);
});

test('weeks: tokens and cost for each week, which starts on Monday', () => {
  const { queries } = world();
  const weeks = plain(queries.weeks(mine));
  assert.deepEqual(
    weeks.map(({ week, input, output }) => [week, input, output]),
    [
      ['2026-11-30', 1_200_000, 1_000_100],
      ['2026-12-07', 10, 0],
    ],
  );
  assert.equal(weeks[0].costUsd, 30.0025 + 0.5);
  assert.equal(weeks[1].costUsd, 0);
  assert.deepEqual(
    weeks.map(({ unpriced }) => unpriced),
    [0, 1],
  );
});

test('sessions: the one that did something last first, with its span and its counts', () => {
  const { queries } = world();
  const rows = plain(queries.sessionRows(mine, 10));
  assert.deepEqual(
    rows.map(({ sessionId }) => sessionId),
    ['s2', 's1'],
  );
  assert.deepEqual(rows[1], { sessionId: 's1', startedAt: at(1, 10), endedAt: at(2, 9), actions: 5, errors: 1, agents: 1 });
  assert.equal(queries.sessionRows(mine, 1).length, 1);
});

test('an action is found by its id, with the transcript it is in', () => {
  const { queries } = world();
  const [first] = queries.search(['s1'], { sessionId: 's1', limit: 1 }).actions;
  const found = plain(queries.action(first.id));
  assert.equal(found.callId, 'a1');
  assert.equal(found.path, '/Users/demo/.claude/s1.jsonl');
  assert.equal(found.sessionId, 's1');
  assert.equal(queries.action(99999), null);
});

test('search: the newest first, a page at a time, to the end', () => {
  const { queries } = world();
  const all = queries.search(['s1', 's2'], { limit: 3 });
  assert.equal(all.actions.length, 3);
  assert.equal(all.more, true);
  assert.deepEqual(
    all.actions.map(({ at: time }) => time),
    [at(3, 8, 1), at(3, 8), at(2, 9)],
  );
  const next = queries.search(['s1', 's2'], { limit: 3, after: all.actions.at(-1).id });
  assert.deepEqual(
    next.actions.map(({ tool }) => tool),
    ['Bash', 'Read', 'Bash'],
  );
  assert.equal(next.more, true);
  const last = queries.search(['s1', 's2'], { limit: 3, after: next.actions.at(-1).id });
  assert.equal(last.actions.length, 1);
  assert.equal(last.more, false);
  assert.equal(queries.search(['s1', 's2'], {}).actions.length, 7);
});

test('search: a session is read in its order, and a page goes on after the last one', () => {
  const { queries } = world();
  const first = queries.search(['s1', 's2'], { sessionId: 's1', limit: 2 });
  assert.deepEqual(
    first.actions.map(({ at: time }) => time),
    [at(1, 10), at(1, 10, 5)],
  );
  assert.equal(first.more, true);
  const second = queries.search(['s1', 's2'], { sessionId: 's1', limit: 10, after: first.actions.at(-1).id });
  assert.deepEqual(
    second.actions.map(({ tool }) => tool),
    ['Read', 'Bash', 'Edit'],
  );
  assert.equal(second.more, false);
  assert.deepEqual(queries.search(['s2'], { sessionId: 's1' }), { actions: [], more: false });
});

test('search: by text in the target or in the tool, with the wildcards of LIKE taken as the characters they are', () => {
  const { queries } = world();
  const targets = (text) => queries.search(['s1', 's2'], { text }).actions.map(({ target }) => target);
  assert.deepEqual(targets('%'), ['src/50%_done\\x.ts']);
  assert.deepEqual(targets('_'), ['', 'src/50%_done\\x.ts']);
  assert.deepEqual(targets('\\'), ['src/50%_done\\x.ts']);
  assert.deepEqual(targets('50%_d'), ['src/50%_done\\x.ts']);
  assert.deepEqual(targets('a.ts'), ['/Users/demo/a.ts']);
  assert.deepEqual(targets('docs__sea'), ['']);
  assert.deepEqual(targets('nothing like this'), []);
});

test('search: by tool, by how it ended, by time, and with what is not asked left alone', () => {
  const { queries } = world();
  const ids = ['s1', 's2'];
  assert.equal(queries.search(ids, { tool: 'Bash' }).actions.length, 4);
  assert.deepEqual(
    queries.search(ids, { state: 'error' }).actions.map(({ tool }) => tool),
    ['mcp__docs__search', 'Bash'],
  );
  assert.deepEqual(
    queries.search(ids, { state: 'stopped' }).actions.map(({ tool }) => tool),
    ['Edit'],
  );
  assert.equal(queries.search(ids, { tool: 'Bash', state: 'ok', text: 'npm' }).actions.length, 2);
  assert.equal(queries.search(ids, { since: at(3, 8) }).actions.length, 2);
  assert.equal(queries.search(ids, { until: at(2, 9) }).actions.length, 4);
  assert.equal(queries.search(ids, { unknown: 'x' }).actions.length, 7);
  assert.equal(queries.search(ids, { since: '', until: '' }).actions.length, 7);
});

test('search: a page is of 100 by default and of 500 at most', () => {
  const { store, queries } = activityDb();
  commit(
    store,
    { sessionId: 'big' },
    Array.from({ length: 520 }, (_, i) => call(`c${i}`, at(1, 10, 0, i % 60), 'Read', `/Users/demo/f${i}`)),
  );
  assert.equal(queries.search(['big'], {}).actions.length, 100);
  assert.equal(queries.search(['big'], {}).more, true);
  assert.equal(queries.search(['big'], { limit: 1000 }).actions.length, 500);
  assert.equal(queries.search(['big'], { limit: 1000 }).more, true);
});
