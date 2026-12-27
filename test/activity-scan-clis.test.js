// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of activity-scan.test.js.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { activityDb } = require('../testing/activity-rig');
const { T, world, write, sessionRow, bigTranscript, actionsOf, callLine, ActivityScan, append, current } = require('./helpers/activity-scan-world');

let dir, app;
beforeEach(() => {
  ({ dir, app } = current());
});

test('an index turned off while a transcript is read stops its reading where it is', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  const made = world({
    rows: [sessionRow(file)],
    timing: {
      rest: async () => {
        made.store.saveSetting('p1', 'index', 'off');
      },
    },
  });
  made.scan.note();
  await made.scan.work(60_000);
  assert.deepEqual(
    actionsOf(made.count).map(([, , , target]) => target),
    ['in the first part'],
  );
  assert.deepEqual(made.errors, []);
  assert.equal(made.count('activity_files')[0].stamp, '');
});

test('a transcript that cannot be read is told, and the others go on', async () => {
  const gone = path.join(dir, 'proj', 'gone.jsonl');
  const there = write(path.join(dir, 'proj', 's2.jsonl'), [callLine('a', 1)]);
  fs.writeFileSync(gone, '{}\n');
  const { scan, state, errors, count } = world({ rows: [sessionRow(gone), sessionRow(there, { sessionId: 's2' })] });
  scan.note();
  // It is there when the folder is listed and gone when it is read.
  const originalOpen = fs.openSync;
  fs.openSync = (file, ...rest) => {
    if (file === gone) throw new Error('ENOENT: it was deleted');
    return originalOpen(file, ...rest);
  };
  try {
    assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  } finally {
    fs.openSync = originalOpen;
  }
  assert.equal(errors.length, 1);
  assert.equal(errors[0][1], gone);
  assert.deepEqual(
    actionsOf(count).map(([sessionId]) => sessionId),
    ['s2'],
  );
  assert.equal(state.rows.length, 2);
});

test('the reading takes the time it is given, and what is left waits for the next turn without being listed twice', async () => {
  const files = ['s1', 's2', 's3'].map((id) => write(path.join(dir, 'proj', `${id}.jsonl`), [callLine(id, 1)]));
  let now = 0;
  const { scan, count } = world({ rows: files.map((file, i) => sessionRow(file, { sessionId: `s${i + 1}` })), timing: { now: () => (now += 100) } });
  scan.note();
  assert.deepEqual(await scan.work(150), { read: 1, left: 2 });
  scan.note();
  assert.deepEqual(await scan.work(10_000), { read: 2, left: 0 });
  assert.equal(count('activity_actions').length, 3);
  scan.note();
  assert.deepEqual(await scan.work(0), { read: 0, left: 0 });
});

test('without a pause or a clock of its own it reads with the real ones', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { database, store } = activityDb();
  const scan = new ActivityScan({
    store,
    getHarness: () => ({ id: 'claude', available: () => false, transcriptPath: (row) => row.sessionFile }),
    log: console,
    db: { listProjects: () => [{ id: 'p1', root: app }], getAllMeta: () => new Map(), getAllCached: () => [sessionRow(file)] },
  });
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 1, left: 0 });
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM activity_actions').get().n, 1);
});

test('only the folders said to have changed are looked into, unless all of them were asked for', async () => {
  const one = write(path.join(dir, 'a', 's1.jsonl'), [callLine('a', 1)]);
  const two = write(path.join(dir, 'b', 's2.jsonl'), [callLine('b', 2)]);
  const rows = [sessionRow(one, { folder: 'a' }), sessionRow(two, { sessionId: 's2', folder: 'b' })];
  const { scan, count, state } = world();
  // The first look, at everything there is: nothing yet.
  assert.equal((await scan.work(1000)).read, 0);
  state.rows = rows;
  scan.note(['a']);
  scan.note(['a']);
  assert.equal((await scan.work(1000)).read, 1);
  assert.deepEqual(
    actionsOf(count).map(([sessionId]) => sessionId),
    ['s1'],
  );
  scan.note();
  scan.note(['a']);
  assert.equal((await scan.work(1000)).read, 1);
  assert.deepEqual(
    actionsOf(count)
      .map(([sessionId]) => sessionId)
      .sort(),
    ['s1', 's2'],
  );
});

test('a session of an unknown CLI is read as a Claude Code one', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { scan, count } = world({ rows: [sessionRow(file, { runtime: 'mystery' })] });
  scan.note();
  await scan.work(1000);
  assert.equal(count('activity_actions').length, 1);
  assert.equal(count('activity_sessions')[0].cli, 'mystery');
});

// --- Codex ---

const codexLine = (n, type, payload) => ({ timestamp: T(n), type, payload });
const rollout = (parent, id, command) => [
  codexLine(0, 'session_meta', parent ? { parent_thread_id: parent } : {}),
  codexLine(1, 'response_item', { type: 'function_call', call_id: id, name: 'shell', arguments: JSON.stringify({ command }) }),
  codexLine(2, 'response_item', { type: 'function_call_output', call_id: id, output: 'Exit code: 0' }),
];

function codexWorld(files, { rows, available = true } = {}) {
  const folder = path.join(dir, 'codex');
  const codex = {
    id: 'codex',
    available: () => available,
    transcriptPath: (row) => row.sessionFile,
    listFolders: () => ['codex/2026/12'],
    folderPath: (name) => path.join(folder, name),
    listTranscripts: (place) => {
      const names = fs.readdirSync(place);
      return names.map((name, i) => path.join(place, names[i ^ 1] ?? name));
    },
    sessionIdFromPath: (file) => path.basename(file, '.jsonl').replace(/^rollout-/, ''),
  };
  const parentFile = write(path.join(folder, '2026', '12', 'rollout-thread-a.jsonl'), rollout(null, 'p', 'echo parent'));
  for (const [name, lines] of Object.entries(files)) write(path.join(folder, '2026', '12', `rollout-${name}.jsonl`), lines);
  const listed = rows ?? [sessionRow(parentFile, { sessionId: 'thread-a', folder: 'codex/2026/12', runtime: 'codex' })];
  return world({ rows: listed, harnesses: { codex } });
}

test("the rollouts of Codex's subagents, which are in no list, are filed under the thread that started them", async () => {
  const { scan, count } = codexWorld({
    'thread-b': rollout('thread-a', 'b', 'echo child'),
    'thread-c': rollout('thread-b', 'c', 'echo grandchild'),
    'thread-d': rollout('thread-ghost', 'd', 'echo orphan'),
    'thread-e': rollout(null, 'e', 'echo own'),
  });
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 3, left: 0 });
  assert.deepEqual(
    actionsOf(count).sort(),
    [
      ['thread-a', 'thread-b', 'Bash', 'echo child', 'ok'],
      ['thread-a', 'thread-c', 'Bash', 'echo grandchild', 'ok'],
      ['thread-a', null, 'Bash', 'echo parent', 'ok'],
    ].sort(),
  );
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 0, left: 0 });
});

test('a subagent of a subagent read in an earlier turn is found through the store', async () => {
  const folder = path.join(dir, 'codex', '2026', '12');
  const { scan, count } = codexWorld({ 'thread-b': rollout('thread-a', 'b', 'echo child') });
  scan.note();
  await scan.work(1000);
  write(path.join(folder, 'rollout-thread-c.jsonl'), rollout('thread-b', 'c', 'echo later'));
  scan.note(['codex/2026/12']);
  assert.equal((await scan.work(1000)).read, 1);
  assert.ok(actionsOf(count).some(([sessionId, agent, , target]) => sessionId === 'thread-a' && agent === 'thread-c' && target === 'echo later'));
});

test('Codex is looked into only for its own folders, and only when it is there', async () => {
  const absent = codexWorld({ 'thread-b': rollout('thread-a', 'b', 'echo child') }, { available: false });
  absent.scan.note();
  assert.deepEqual(await absent.scan.work(1000), { read: 1, left: 0 });
  const other = codexWorld({ 'thread-b': rollout('thread-a', 'b', 'echo child') });
  assert.deepEqual(await other.scan.work(1000), { read: 2, left: 0 });
  append(path.join(dir, 'codex', '2026', '12', 'rollout-thread-b.jsonl'), '{}\n');
  other.scan.note(['some-claude-folder']);
  assert.deepEqual(await other.scan.work(1000), { read: 0, left: 0 });
  other.scan.note(['codex/2026/12']);
  assert.deepEqual(await other.scan.work(1000), { read: 1, left: 0 });
});

test('a rollout of Codex with no session of the lists is opened once, and found when its parent is listed', async (t) => {
  const { scan, state, count } = codexWorld({ 'thread-d': rollout('thread-late', 'd', 'echo orphan'), 'thread-e': rollout(null, 'e', 'echo own') });
  await scan.work(1000);
  const open = t.mock.method(fs, 'openSync');
  scan.note();
  assert.deepEqual([await scan.work(1000), open.mock.callCount()], [{ read: 0, left: 0 }, 0]);
  const late = write(path.join(dir, 'codex', '2026', '12', 'rollout-thread-late.jsonl'), rollout(null, 'l', 'echo late'));
  state.rows = [...state.rows, sessionRow(late, { sessionId: 'thread-late', folder: 'codex/2026/12', runtime: 'codex' })];
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  assert.ok(actionsOf(count).some(([sessionId, agent]) => sessionId === 'thread-late' && agent === 'thread-d'));
});

// --- OpenCode ---

const opencodeMessage = (n, id, command) => ({
  id: `msg${n}`,
  type: 'assistant',
  seq: n,
  time_created: Date.parse(T(n)),
  data: { time: { created: Date.parse(T(n)) }, model: { id: 'gpt-5.4' }, tokens: { input: 10, output: 2 }, content: [{ type: 'tool', id, name: 'bash', state: { status: 'completed', input: { command } }, time: {} }] },
});

function opencodeWorld(script) {
  const asked = [];
  const harness = {
    id: 'opencode',
    available: () => true,
    sessionStamp: ({ sessionId }) => `${sessionId}@${script.stamp}`,
    childSessionIds: (id) => (id === 'o1' ? ['o1-child'] : []),
    readMessagesSince: (sessionId, cursor) => {
      asked.push([sessionId, cursor]);
      return script.answer(sessionId, cursor);
    },
  };
  const rows = [{ sessionId: 'o1', folder: 'opencode', projectPath: app, runtime: 'opencode', sessionFile: null, aiTitle: null, summary: 'Summary' }];
  return { ...world({ rows, harnesses: { opencode: harness } }), asked };
}

test('a session of OpenCode is read from where the database was read last, with its children', async () => {
  const script = {
    stamp: 't1',
    answer: (sessionId, cursor) => (sessionId === 'o1-child' ? { messages: [opencodeMessage(5, 'k1', 'echo child')], cursor: 1, reset: false } : { messages: cursor === 0 ? [opencodeMessage(1, 'p1', 'echo one')] : [opencodeMessage(2, 'p2', 'echo two')], cursor: cursor + 1, reset: false }),
  };
  const { scan, count, asked } = opencodeWorld(script);
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  assert.deepEqual(asked, [
    ['o1', 0],
    ['o1-child', 0],
  ]);
  script.stamp = 't2';
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  assert.deepEqual(asked.slice(2), [
    ['o1', 1],
    ['o1-child', 1],
  ]);
  assert.deepEqual(
    actionsOf(count)
      .map(([sessionId, agent, , target]) => [sessionId, agent, target])
      .sort(),
    [
      ['o1', null, 'echo one'],
      ['o1', null, 'echo two'],
      ['o1', 'o1-child', 'echo child'],
      ['o1', 'o1-child', 'echo child'],
    ].sort(),
  );
  assert.equal(count('activity_sessions')[0].title, 'Summary');
  assert.equal(count('activity_sessions')[0].cli, 'opencode');
});

test('a session of OpenCode with fewer messages than were read is read again from its start', async () => {
  const script = { stamp: 't1', answer: (sessionId, cursor) => ({ messages: [opencodeMessage(1, `p${cursor}`, `echo from ${cursor}`)], cursor: cursor + 5, reset: false }) };
  const { scan, count } = opencodeWorld(script);
  scan.note();
  await scan.work(1000);
  script.stamp = 't2';
  script.answer = (sessionId) => ({ messages: [opencodeMessage(1, `again-${sessionId}`, 'echo again')], cursor: 1, reset: true });
  scan.note();
  await scan.work(1000);
  assert.deepEqual(
    actionsOf(count)
      .map(([, agent, , target]) => [agent, target])
      .sort(),
    [
      [null, 'echo again'],
      ['o1-child', 'echo again'],
    ].sort(),
  );
});
