// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small rules the sources of the Overview are made of: what an answer that failed is, the words of the agents on a card,
// what a session asks for, the squads, what landed today, the days of the commits, and how the code graphs are.
const { afterEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const main = (name) => require(paths.file(`src/main/${name}`));
const { checked, listFrom, listIn, retryIn, SourceError } = main('overview/reading');
const { withoutWords } = main('overview/agent-words');
const { firstLines } = main('overview/first-lines');
const { askedKindOf } = main('overview/asked-kind');
const { squadsIn } = main('overview/squads');
const { createCounter } = main('overview/commit-days');
const { createGraphStatus } = main('overview/graph-status');
const { landedToday } = main('merge-queue/landed-today');
const { sessionTitle } = main('session-title');
const { onShownRun } = main('task-shown-run');
const { isWritten } = main('project-note');

afterEach(() => mock.timers.reset());

test('an answer that says it failed is an error, never an empty list', async () => {
  for (const good of [null, 'text', [], { items: [] }, { ok: true }, { error: null }]) assert.equal(checked(good), good);
  const failureOf = (answer) => {
    try {
      return checked(answer) && null;
    } catch ({ message, code, resetAt }) {
      return { message, code, resetAt };
    }
  };
  assert.deepEqual(failureOf({ error: 'gh is missing', code: 'gh-missing' }), { message: 'gh is missing', code: 'gh-missing', resetAt: null });
  assert.deepEqual(failureOf({ ok: false }), { message: 'The computer could not read it.', code: null, resetAt: null });
  assert.deepEqual(failureOf({ error: { a: 1 }, code: 7, resetAt: Infinity }), { message: 'The computer could not read it.', code: null, resetAt: null });
  assert.throws(() => listIn({ items: [] }, 'the schedules'), { message: 'The computer did not list the schedules.' });
  const ask = async (...asked) => (asked[1] ? asked : null);
  assert.deepEqual(await listFrom(ask, ['get-plans', 'p1'], 'the plans'), ['get-plans', 'p1']);
  await assert.rejects(listFrom(ask, ['get-plans'], 'the plans'), { message: 'The computer did not list the plans.' });
});

test('what failed is tried again in a minute, or when a limit of requests ends', () => {
  assert.equal(retryIn(new Error('no'), 1000), 60_000);
  assert.equal(retryIn(new SourceError('no', { resetAt: 5000 }), 1000), 4000);
  assert.equal(retryIn(new SourceError('no', { resetAt: 500 }), 1000), 60_000, 'one that ended already');
});

test('the words of the agents are left out for a device they are turned off on, of an answer and of the last one', () => {
  const marks = { state: 'ready', value: { unread: [{ sessionId: 's', title: 'T', said: 'Done' }] }, readAt: 1 };
  const waiting = {
    state: 'error',
    message: 'no',
    last: {
      readAt: 1,
      value: {
        items: [
          { kind: 'question', text: 'Red?' },
          { kind: 'diff', file: 'a.ts' },
        ],
      },
    },
  };
  assert.deepEqual(withoutWords('computer', 'marks', marks).value, { unread: [{ sessionId: 's', title: 'T', said: null }] });
  assert.deepEqual(withoutWords('phone', 'marks', { ...marks, state: 'error', value: undefined, last: { value: marks.value, readAt: 1 } }), { state: 'error', readAt: 1, last: { readAt: 1, value: { unread: [{ sessionId: 's', title: 'T', said: null }] } } });
  assert.deepEqual(withoutWords('phone', 'waiting', waiting).last.value.items, [
    { kind: 'question', text: null },
    { kind: 'diff', file: 'a.ts' },
  ]);
  const permission = { state: 'ready', value: { items: [{ kind: 'permission', sessionId: 's', call: { callId: 'c', tool: 'Bash', text: 'ls' } }] } };
  assert.deepEqual(withoutWords('phone', 'waiting', permission).value.items, [{ kind: 'permission', sessionId: 's' }]);
  assert.equal(withoutWords('computer', 'waiting', waiting), waiting, 'here a question comes without them already');
  assert.equal(withoutWords('phone', 'plan', marks), marks);
  assert.deepEqual(withoutWords('phone', 'marks', { state: 'ready', value: { other: 1 } }), { state: 'ready', value: { other: 1 } });
  assert.deepEqual(withoutWords('phone', 'waiting', { state: 'ready', value: { other: 1 } }), { state: 'ready', value: { other: 1 } });
  assert.deepEqual(withoutWords('phone', 'waiting', { state: 'off', text: 'Off' }), { state: 'off', text: 'Off' });
});

test('the first lines of a message are five at most, in plain text and with the secrets masked', () => {
  const text = ['# All **done**', '', '```ts', '`run()` is ~~slow~~ [quick](https://example.com/a)', '```', '---', '| Name | Size |', '|---|---|', '| a.ts | 3 |', '- [x] tests', '> <b>quoted</b>', '-', 'sixth', 'seventh'].join('\r\n');
  assert.equal(firstLines(text), 'All done\nrun() is slow quick\nName · Size\na.ts · 3\n• tests');
  assert.equal(firstLines('\u001b[31mred\u001b[0m <!-- hidden'), 'red');
  assert.equal(firstLines('***\n\n<br>\n#'), '');
  assert.equal(firstLines('a < b and c > d'), 'a < b and c > d', 'a sign is not a tag');
  const secret = `ghp_${'a1B2'.repeat(9)}`;
  assert.ok(!firstLines(`The token is **${secret}**`).includes(secret));
  const long = firstLines('word '.repeat(400));
  assert.ok(long.length <= 600 && long.endsWith('word…'));
});

test('what a session asks for is known from the phrases of its CLI alone', () => {
  const kinds = {
    'Claude needs your approval for the plan': 'plan',
    'Claude Code needs your permission to use Bash': 'permission',
    'Claude wants to enter plan mode': 'permission',
    'approve plan': 'plan',
    'approve Bash: ls': 'permission',
    'answer: Red or blue?': 'question',
    'Permission needs input': 'permission',
    'Input needs response': 'question',
    'Approval requested: rm': 'permission',
    'Codex wants to edit a.ts': 'permission',
    'Plan mode prompt: go?': 'plan',
    ' Question: which? ': 'question',
    'Needs your input': null,
    'permission prompt': null,
    'I need your approval for the plan': null,
  };
  for (const [words, kind] of Object.entries(kinds)) assert.equal(askedKindOf(words, null), kind, words);
  const { TITLED_NOTICE } = main('harnesses/claude-signals');
  assert.equal(askedKindOf(`${TITLED_NOTICE}Fix it: answer: Red?`, 'Fix it'), null, 'after a title come the words of the agent');
});

test('the squads: the latest first, each session after the one that started it', () => {
  const row = (id, launchedBy, at) => ({ id, launchedBy, at });
  const told = (rows) => {
    const { members, count } = squadsIn(rows);
    return [count, members.map(({ row: { id }, depth }) => `${id}${depth}`).join(' ')];
  };
  assert.deepEqual(told([row('lone', null, 99), row('a', null, 1), row('a0', 'a', null), row('a1', 'a', 5), row('a2', 'a', 7), row('a3', 'a', null), row('a21', 'a2', null), row('b', null, null), row('b1', 'b', 9)]), [2, 'b0 b11 a0 a21 a212 a11 a01 a31']);
  assert.deepEqual(told([row('x', 'client:1', 3), row('y', 'elsewhere', null), row('self', 'self', 1)]), [3, 'x0 self0 y0'], 'one started from outside the list stands by itself');
  assert.deepEqual(told([row('one', 'two', 1), row('two', 'one', 2)]), [1, 'two0 one1'], 'two that started each other are one squad');
  assert.deepEqual(told([]), [0, '']);
});

test('landed today is counted by the day of this computer, and says when there may be more', () => {
  const now = new Date(2026, 11, 24, 9).getTime();
  const midnight = new Date(2026, 11, 24).getTime();
  const entry = (state, finishedAt) => ({ state, finishedAt });
  const entries = [entry('landed', midnight), entry('landed', midnight - 1), entry('landed', null), entry('rejected', now)];
  const until = new Date(2026, 11, 25).getTime();
  assert.deepEqual(landedToday(entries, now), { count: 1, until });
  assert.deepEqual(landedToday(entries, now, 4), { count: 1, until }, 'one of yesterday is still remembered: all of today are');
  assert.deepEqual(landedToday([entry('landed', now), entry('rejected', now)], now, 2), { count: 1, isLeast: true, until });
  assert.deepEqual(landedToday([entry('landed', now)], now, 2), { count: 1, until });
});

test('the days of the commits: 26 weeks from a Monday, each commit once, across the change of the clock', () => {
  const zone = process.env.TZ;
  process.env.TZ = 'Europe/Rome';
  try {
    const { from, today, since, add, read } = createCounter(new Date(2026, 9, 28, 10).getTime()); // a Wednesday, after the clock went back on the 25th
    assert.deepEqual([from, today], ['2026-05-04', '2026-10-28']);
    assert.equal(since * 1000, new Date(2026, 4, 4).getTime());
    const at = (...when) => new Date(2026, ...when).getTime() / 1000;
    const counts = new Map();
    add(counts, 'a', at(9, 25, 0, 0));
    add(counts, 'b', at(9, 25, 23, 59));
    add(counts, 'c', at(9, 26, 0, 0));
    add(counts, 'c', at(9, 27, 0, 0));
    add(counts, 'd', at(4, 3, 23, 59));
    add(counts, 'e', at(9, 29, 0, 0));
    add(counts, 'f', NaN);
    add(counts, 'g', at(9, 28, 23, 59));
    assert.deepEqual(read(counts), {
      items: [
        { day: '2026-10-25', count: 2 },
        { day: '2026-10-26', count: 1 },
        { day: '2026-10-28', count: 1 },
      ],
      total: 4,
    });
    const other = new Map();
    add(other, 'a', at(9, 25, 12));
    assert.deepEqual(read(other), { items: [], total: 0 }, 'a clone has nothing of its own');
    const spring = createCounter(new Date(2026, 2, 30, 1).getTime());
    const days = new Map();
    spring.add(days, 'x', new Date(2026, 2, 29, 23, 30).getTime() / 1000);
    spring.add(days, 'y', new Date(2026, 2, 30, 0, 0).getTime() / 1000);
    assert.deepEqual(spring.read(days).items, [
      { day: '2026-03-29', count: 1 },
      { day: '2026-03-30', count: 1 },
    ]);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test('the code graphs: a project that never used them asks nothing, and who asks together asks once', async () => {
  const asked = [];
  let settings = {};
  let status = { folders: [] };
  const graphs = createGraphStatus(async (channel, id) => {
    asked.push(`${channel} ${id}`);
    return channel === 'get-knowledge-settings' ? { settings } : status;
  });
  assert.equal(await graphs.of('p1'), null);
  for (settings of [{ enabled: true }, { names: { '/a': 'a' } }, { indexed: { '/a': true } }]) assert.equal(await graphs.of('p1'), status);
  asked.length = 0;
  await Promise.all([graphs.of('p1'), graphs.of('p1')]);
  assert.equal(asked.filter((line) => line.startsWith('get-knowledge-status')).length, 1);
  settings = {};
  graphs.hear('other', [{ projectId: 'p2', reason: 'job' }]);
  assert.equal(await graphs.of('p2'), null);
  graphs.hear('knowledge-changed', [{ projectId: 'p2', reason: 'job' }]);
  graphs.hear('knowledge-changed', [{ reason: 'job' }]);
  assert.equal(await graphs.of('p2'), status, 'a first index is not in the settings until it ends');
  for (status of [{ client: { halted: true, error: 'exit 1' } }, { client: { halted: true } }, { error: 'no answer' }, null]) await assert.rejects(graphs.of('p2'), SourceError);
  status = { client: { halted: true, error: 'exit 1' } };
  await assert.rejects(graphs.of('p2'), { message: 'codebase-memory-mcp keeps stopping: it can be started again in Node Knowledge. exit 1' });
});

test('an answer about the code graphs from before a change is not given to who asks after it', async () => {
  const answers = [];
  const graphs = createGraphStatus((channel) =>
    channel === 'get-knowledge-settings'
      ? { settings: { enabled: true } }
      : new Promise((resolve) => {
          answers.push(resolve);
        }),
  );
  const settle = () =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });
  const before = graphs.of('p1');
  await settle();
  const meanwhile = graphs.of('p1');
  await settle();
  assert.equal(answers.length, 1);
  graphs.hear('knowledge-changed', [{ projectId: 'p1', reason: 'settings' }]);
  const after = graphs.of('p1');
  await settle();
  answers[0]({ n: 1 });
  await settle();
  const joined = graphs.of('p1');
  await settle();
  assert.equal(answers.length, 2, 'the end of the old question does not forget the new one');
  answers[1]({ n: 2 });
  assert.deepEqual(await Promise.all([before, meanwhile, after, joined]), [{ n: 1 }, { n: 1 }, { n: 2 }, { n: 2 }]);
});

test('a session is called what the user, its transcript or its terminal says, on one short line', () => {
  const all = { client: 'App', meta: { name: 'Mine' }, row: { aiTitle: 'By the AI', summary: 'First words' }, live: { _cliTitle: 'Terminal' } };
  const seen = [sessionTitle(all)];
  for (const key of ['client', 'meta']) seen.push(sessionTitle(Object.assign(all, { [key]: null })));
  seen.push(sessionTitle({ ...all, row: { summary: '<b>First</b>\n words' } }), sessionTitle({ ...all, row: null }), sessionTitle({ meta: null, row: null, live: null }));
  assert.deepEqual(seen, ['App', 'Mine', 'By the AI', 'First words', 'Terminal', '']);
  assert.equal(sessionTitle({ meta: { name: 'x'.repeat(200) }, row: null, live: null }).length, 80);
  const otherCli = { id: 'c', name: 'My CLI' };
  assert.deepEqual([sessionTitle({ meta: null, row: null, live: { otherCli } }), sessionTitle({ meta: { name: 'Mine' }, row: null, live: { otherCli } })], ['My CLI', 'Mine'], 'a CLI the user added');
});

test('a task is stopped in the run the page shows, not in the one that took its place', () => {
  let run = { running: true, startedAt: 5 };
  const act = () => 'stopped';
  const other = { ok: false, error: 'This run has already ended.', code: 'other-run' };
  assert.equal(
    onShownRun(() => run, 5, act),
    'stopped',
  );
  assert.deepEqual(
    onShownRun(() => run, 4, act),
    other,
  );
  assert.equal(
    onShownRun(() => run, undefined, act),
    'stopped',
    'a page of an older app does not say which one',
  );
  run = { running: false, startedAt: 5 };
  assert.deepEqual(
    onShownRun(() => run, 5, act),
    other,
  );
  assert.deepEqual(
    onShownRun(() => null, 5, act),
    other,
  );
});

test('a note with only the title it was made with is an empty one', () => {
  assert.deepEqual(['', ' \n', '# One note\n', '# One note\nmine', 'mine'].map(isWritten), [false, false, false, true, true]);
});
