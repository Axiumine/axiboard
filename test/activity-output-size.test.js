// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The size of what the tools gave back: the only thing kept of an answer. How
// each CLI's is measured, how it is kept and taken away, and what it sums up to.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { activityDb, at, by, call, commit, plain, result } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { sizeOf, withoutSizes } = require(paths.file('src/main/activity/events'));
const { claudeReader } = require(paths.file('src/main/activity/extract-claude'));
const { codexReader } = require(paths.file('src/main/activity/extract-codex'));
const { readOpencodeMessages } = require(paths.file('src/main/activity/extract-opencode'));
const { ActivityStore } = require(paths.file('src/main/activity/store'));
const { ActivityScan } = require(paths.file('src/main/activity/scan'));
const { ActivityService } = require(paths.file('src/main/activity/service'));
const text = require(paths.file('shared/src/activity-text'));

const APP = '/Users/demo/app';
const T = (n) => `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`;
const sized = (id, time, chars) => ({ ...result(id, time), outputChars: chars });

test('a size is the characters of the text, and nothing of what is no text', () => {
  assert.equal(sizeOf('héllo'), 5);
  assert.equal(sizeOf(''), 0);
  assert.equal(sizeOf([{ type: 'text', text: 'abc' }, { type: 'image', source: { data: 'x'.repeat(100) } }, { text: 'de' }]), 5);
  assert.equal(sizeOf(undefined), undefined);
  assert.equal(sizeOf({ text: 'no' }), undefined);
});

test('of a project that keeps no sizes the events have none', () => {
  const events = [call('a', T(1), 'Bash'), sized('a', T(2), 7), { kind: 'output', id: 'a', at: T(3), outputChars: 9 }];
  assert.deepEqual(
    withoutSizes(events).map((event) => event.outputChars),
    [undefined, null, null],
  );
});

test('Claude Code: the text of the result, not what the CLI keeps beside it', () => {
  const found = [];
  const reader = claudeReader((event) => found.push(event), { agent: null });
  const line = (id, content, extra = {}) =>
    JSON.stringify({
      type: 'user',
      timestamp: T(1),
      message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
      ...extra,
    });
  reader.line(line('saved', '<persisted-output>preview</persisted-output>', { toolUseResult: { stdout: 'x'.repeat(50_000) } }));
  reader.line(line('none'));
  assert.equal(found[0].outputChars, 44);
  assert.ok(!('outputChars' in found[1]));
});

/** What a Codex rollout tells of some lines. */
function codex(lines, saved) {
  const found = [];
  const reader = codexReader((event) => found.push(event), { agent: null }, saved);
  for (const [time, type, payload] of lines) reader.line(JSON.stringify({ timestamp: T(time), type, payload }));
  return { found, state: JSON.parse(JSON.stringify(reader.state())) };
}

const asked = (n, id, name = 'shell') => [n, 'response_item', { type: 'function_call', call_id: id, name, arguments: '{}' }];
const answered = (n, id, output) => [n, 'response_item', { type: 'function_call_output', call_id: id, output }];
const done = (n, item) => [n, 'event_msg', { type: 'item_completed', item }];

test("Codex: an item has the size of the answer it kept, a command's output or an MCP result", () => {
  const sizeOfItem = (item) => codex([done(1, { id: 'i', ...item })]).found[1].outputChars;
  assert.equal(sizeOfItem({ type: 'CommandExecution', command: 'ls', aggregated_output: 'abcd' }), 4);
  assert.equal(sizeOfItem({ type: 'McpToolCall', result: { content: [{ type: 'text', text: 'abc' }] } }), 3);
  assert.equal(sizeOfItem({ type: 'McpToolCall', result: { Ok: { content: [{ type: 'text', text: 'ab' }] } } }), 2);
  assert.equal(sizeOfItem({ type: 'McpToolCall', result: 'plain' }), 5);
  assert.equal(sizeOfItem({ type: 'FileChange', changes: {} }), undefined);
});

test('Codex: the answer of a call told by its item says what the model got, also read later', () => {
  const first = codex([asked(1, 'c1'), done(2, { type: 'CommandExecution', id: 'c1', command: 'ls', aggregated_output: 'x'.repeat(90) })]);
  assert.deepEqual(first.state.told, ['c1']);
  const later = codex([answered(3, 'c1', 'cut'), answered(4, 'other', 'ignored'), answered(5, 'c1')], first.state);
  assert.deepEqual(later.found, [{ kind: 'output', id: 'c1', at: T(3), outputChars: 3 }]);
});

test("Codex: the answer of a script is no item's, and only a few calls are remembered", () => {
  const script = codex([asked(1, 'x', 'exec'), done(2, { type: 'CommandExecution', id: 'nested', command: 'ls' }), answered(3, 'x', 'all of it')]);
  assert.deepEqual(
    script.found.map((event) => event.id),
    ['nested', 'nested'],
  );
  const many = Array.from({ length: 20 }, (_, i) => [asked(1, `c${i}`), done(2, { type: 'CommandExecution', id: `c${i}`, command: 'ls' })]).flat();
  assert.equal(codex(many).state.told.length, 16);
});

test('OpenCode: the content of a tool that ran, the error of one that failed', () => {
  const found = [];
  const part = (id, state) => ({ type: 'tool', id, name: 'bash', state: { input: {}, ...state } });
  readOpencodeMessages(
    [{ id: 'm', type: 'assistant', seq: 1, time_created: Date.parse(T(1)), data: { content: [part('ok', { status: 'completed', content: [{ type: 'text', text: 'four' }] }), part('bad', { status: 'error', error: { message: 'no such file' }, content: [] }), part('empty', { status: 'completed' })] } }],
    (event) => found.push(event),
    { agent: null },
  );
  assert.deepEqual(
    found.filter((event) => event.kind === 'result').map((event) => event.outputChars),
    [4, 12, undefined],
  );
});

const sizes = (database) => plain(database.prepare('SELECT callId, outputChars FROM activity_actions ORDER BY id').all());

test('one answer is counted on one action, whenever its size comes', () => {
  const { database, store, queries } = activityDb();
  commit(store, {}, [call('patch', at(1), 'Edit', ['a.ts', 'b.ts']), sized('patch', at(1, 10, 1), 100), call('late', at(1, 11), 'Bash', 'ls'), result('late', at(1, 11, 1))]);
  commit(store, {}, [
    { kind: 'output', id: 'late', at: at(1, 11, 2), outputChars: 8 },
    { kind: 'output', id: 'late', at: at(1, 11, 3), outputChars: null },
  ]);
  assert.deepEqual(sizes(database), [
    { callId: 'patch', outputChars: 100 },
    { callId: 'patch', outputChars: null },
    { callId: 'late', outputChars: 8 },
  ]);
  const tools = queries.tools({ sessionIds: ['s1'] });
  assert.deepEqual(
    tools.map(({ tool, outputChars }) => [tool, outputChars]),
    [
      ['Edit', 100],
      ['Bash', 8],
    ],
  );
  store.dropSizes(['s1']);
  assert.ok(queries.tools({ sessionIds: ['s1'] }).every((one) => !('outputChars' in one)));
  assert.equal(sizes(database).length, 3);
});

test('a database of before gets the column, and its actions have no size', () => {
  const database = memoryDatabase();
  database.exec(`CREATE TABLE activity_actions (id INTEGER PRIMARY KEY AUTOINCREMENT, fileId INTEGER NOT NULL, sessionId TEXT NOT NULL,
    agent TEXT, callId TEXT NOT NULL, at TEXT NOT NULL, tool TEXT NOT NULL, target TEXT NOT NULL, gist TEXT, state TEXT NOT NULL DEFAULT 'open', durationMs INTEGER);
    CREATE INDEX activity_actions_sum ON activity_actions (sessionId, tool);
    INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target) VALUES (1, 's', 'c', '2026-12-01', 'Bash', 'ls')`);
  assert.deepEqual(new ActivityStore(database).stamps(), new Map());
  assert.deepEqual(new ActivityStore(database).stamps(), new Map(), 'and only once');
  assert.deepEqual(sizes(database), [{ callId: 'c', outputChars: null }]);
  const indexes = database.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'activity_actions_s%'").all();
  assert.deepEqual(indexes.map(({ name }) => name).sort(), ['activity_actions_session', 'activity_actions_sizes']);
});

test('the reading of a transcript keeps the size of an answer, unless the project turned it off', async () => {
  const app = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-size-')));
  const file = path.join(app, 's1.jsonl');
  const line = (type, block) => JSON.stringify({ type, timestamp: T(1), message: { content: [block] } });
  fs.writeFileSync(file, `${line('assistant', { type: 'tool_use', id: 'a', name: 'Bash', input: {} })}\n${line('user', { type: 'tool_result', tool_use_id: 'a', content: 'x' })}\n`);
  const row = { sessionId: 's1', folder: 'f', projectPath: app, runtime: 'claude', sessionFile: file, aiTitle: null, summary: null };
  for (const [isOff, expected] of [
    [false, 1],
    [true, null],
  ]) {
    const { database, store } = activityDb();
    if (isOff) store.saveSetting('p', 'output', 'off');
    const claude = { id: 'claude', available: () => false, transcriptPath: (of) => of.sessionFile };
    const db = { listProjects: () => [{ id: 'p', root: app }], getAllMeta: () => new Map(), getAllCached: () => [row] };
    await new ActivityScan({ store, db, getHarness: () => claude, log: console, rest: async () => {} }).work(1000);
    assert.deepEqual(sizes(database), [{ callId: 'a', outputChars: expected }]);
  }
  fs.rmSync(app, { recursive: true, force: true });
});

/** A project whose session gave back three long outputs of one command, and a short one. */
function project() {
  const database = memoryDatabase();
  const service = new ActivityService({
    database,
    progress: () => null,
    todosOf: () => [],
    db: { listProjects: () => [{ id: 'p', root: APP }], getAllMeta: () => new Map(), getMeta: () => null, getCachedSessionInfo: () => null },
  });
  const long = [1, 2, 3].flatMap((n) => [call(`l${n}`, at(1, 10, n), 'Bash', 'npm test'), sized(`l${n}`, at(1, 10, n, 5), 20_000 + n)]);
  commit(service.store, { sessionId: 's', projectPath: APP, title: 'Long ones' }, [...long, by('helper', call('short', at(1, 11), 'Read', `${APP}/a.ts`)), sized('short', at(1, 11, 1), 10), call('unknown', at(1, 12), 'Grep', 'x')]);
  return service;
}

test('the overview lists the largest outputs, and their signal apart from the others', async () => {
  const overview = await project().overview('p');
  assert.deepEqual(
    overview.largest.map(({ callId, outputChars, title }) => [callId, outputChars, title]),
    [
      ['l3', 20_003, 'Long ones'],
      ['l2', 20_002, 'Long ones'],
      ['l1', 20_001, 'Long ones'],
      ['short', 10, 'Long ones'],
    ],
  );
  assert.deepEqual(
    overview.outputSignals.map(({ kind, subject, count }) => [kind, subject, count]),
    [['large-output', 'npm test', 3]],
  );
  assert.ok(
    overview.signals.every(({ kind }) => kind !== 'large-output'),
    'an app of before cannot word it',
  );
  assert.deepEqual(
    text.allSignals(overview).map(({ kind }) => kind),
    ['large-output'],
  );
});

test('a search finds the actions of the signal, each with its size', () => {
  const { actions } = project().search('p', { signal: { kind: 'large-output', subject: 'npm test' } });
  assert.deepEqual(
    actions.map(({ outputChars }) => outputChars),
    [20_003, 20_002, 20_001],
  );
});

test('without the review there is no signal; with the sizes off, nothing of them, and they are deleted', async () => {
  const service = project();
  service.saveSetting('p', 'review', 'off');
  assert.deepEqual((await service.overview('p')).outputSignals, []);
  assert.equal(service.saveSetting('p', 'output', 'off').output, false);
  const overview = await service.overview('p');
  assert.ok(!('largest' in overview) && !('outputSignals' in overview));
  assert.ok(overview.tools.every((one) => !('outputChars' in one)));
  service.saveSetting('p', 'output', 'on');
  assert.deepEqual((await service.overview('p')).largest, [], 'what was deleted does not come back by itself');
});

test('the words: a size in characters, the signal, and the signals of a computer of before', () => {
  assert.equal(text.formatSize(950), '950 chars');
  assert.equal(text.formatSize(142_300), '142 k chars');
  const signal = { kind: 'large-output', subject: 'mcp__docs__search', count: 4, sessions: 2, errors: 0, actions: [] };
  assert.deepEqual(text.signalText(signal), { subject: 'docs: search', detail: 'gave back a very long output 4 times in 2 sessions: ask for less, or cut it' });
  assert.deepEqual(text.allSignals({ signals: [signal] }), [signal]);
});

test('the largest outputs and their signal are each asked in a turn of their own', async () => {
  const service = project();
  for (const review of ['on', 'off']) {
    service.saveSetting('p', 'review', review);
    const order = [];
    const spied =
      (name, ask) =>
      (...args) => {
        order.push(name);
        setImmediate(() => order.push(`after ${name}`));
        return ask(...args);
      };
    const { queries, signals } = service;
    const { weeks, largest } = queries;
    queries.weeks = spied('weeks', weeks.bind(queries));
    queries.largest = spied('largest', largest.bind(queries));
    service.signals = (range, kinds) => (kinds.includes('large-output') ? spied('large-output', signals)(range, kinds) : signals(range, kinds));
    await service.overview('p');
    Object.assign(queries, { weeks, largest });
    service.signals = signals;
    assert.deepEqual(order.slice(0, 3), ['weeks', 'after weeks', 'largest']);
    if (review === 'on') assert.deepEqual(order.slice(3, 5), ['after largest', 'large-output']);
  }
});

test('the column of the outputs is as wide as the sizes written in it, so the rows stay aligned', () => {
  const css = fs.readFileSync(paths.file('src/renderer/legacy/activity.css'), 'utf8');
  // "12.3 k chars" is some 71px at the size of the rows.
  assert.ok(Number(/\.ac-row-output \{ min-width: (\d+)px/.exec(css)?.[1]) >= 76);
});
