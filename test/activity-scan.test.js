// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reading of the transcripts in the worker (src/main/activity/scan.ts): what
// is read when, from where, and what is left alone.
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { activityDb, plain } = require('../testing/activity-rig');
const paths = require('../testing/paths');

const { ActivityScan } = require(paths.file('src/main/activity/scan'));
const { READ_AS } = require(paths.file('src/main/activity/sources'));

let dir;
let app;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-scan-')));
  app = path.join(dir, 'app');
  fs.mkdirSync(app);
});
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const T = (n = 0) => `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`;
const write = (file, lines) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, lines.map(line => `${typeof line === 'string' ? line : JSON.stringify(line)}\n`).join('')); return file; };
const append = (file, text) => fs.appendFileSync(file, text);
const callLine = (id, n, command = 'ls') => ({ type: 'assistant', timestamp: T(n), message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
const resultLine = (id, n, isError = false) => ({ type: 'user', timestamp: T(n), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x', ...(isError && { is_error: true }) }] } });
const answerLine = (id, n, output = 5, content = []) => ({
  type: 'assistant', timestamp: T(n), message: { id, model: 'claude-opus-4-5', usage: { input_tokens: 1, output_tokens: output }, content },
});

const sessionRow = (file, extra = {}) => ({ sessionId: 's1', folder: 'proj', projectPath: app, runtime: 'claude', sessionFile: file, aiTitle: 'A title', summary: null, ...extra });

/** The fake harnesses of the CLIs, and what the worker has: a store, the lists of sessions, the projects. */
function world({ rows = [], projects = [{ id: 'p1', root: app }], meta = new Map(), harnesses = {}, timing = {} } = {}) {
  const { database, store } = activityDb();
  const errors = [];
  const rested = [];
  const claude = { id: 'claude', available: () => true, transcriptPath: row => row.sessionFile };
  const codex = { id: 'codex', available: () => false, transcriptPath: row => row.sessionFile, listFolders: () => [], folderPath: name => name, listTranscripts: () => [], sessionIdFromPath: () => null };
  const known = { claude, codex, ...harnesses };
  const state = { rows };
  const scan = new ActivityScan({
    store, getHarness: id => known[id ?? 'claude'] ?? claude, log: { error: (...args) => errors.push(args) },
    db: { listProjects: () => projects, getAllMeta: () => meta, getAllCached: () => state.rows },
    rest: async (ms) => { rested.push(ms); }, ...timing,
  });
  const count = table => plain(database.prepare(`SELECT * FROM ${table}`).all());
  return { scan, store, database, errors, rested, state, count };
}

const actionsOf = count => count('activity_actions').map(({ sessionId, agent, tool, target, state }) => [sessionId, agent, tool, target, state]);

test('a new worker looks at everything by itself, and then only at what is said to have changed', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  assert.deepEqual(await scan.work(1000), { read: 1, left: 0 });
  assert.equal(count('activity_actions').length, 1);
  append(file, `${JSON.stringify(callLine('b', 2))}\n`);
  assert.deepEqual(await scan.work(1000), { read: 0, left: 0 });
  scan.note(['proj']);
  assert.deepEqual(await scan.work(1000), { read: 1, left: 0 });
});

test('a session is read with its subagents, filed under it', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1, 'ls'), resultLine('a', 2), answerLine('m1', 3)]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-ab12.jsonl'), [callLine('b', 4, 'pwd'), resultLine('b', 5, true)]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'workflows', 'w1', 'agent-cd34.jsonl'), [callLine('c', 6, 'id')]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 3, left: 0 });
  assert.deepEqual(actionsOf(count).sort(), [
    ['s1', 'ab12', 'Bash', 'pwd', 'error'], ['s1', 'cd34', 'Bash', 'id', 'open'], ['s1', null, 'Bash', 'ls', 'ok'],
  ].sort());
  assert.deepEqual(count('activity_sessions').map(({ sessionId, cli, title, projectPath }) => [sessionId, cli, title, projectPath]), [['s1', 'claude', 'A title', app]]);
  assert.equal(count('activity_usage')[0].output, 5);
});

test('a transcript that grows is read from where it ended, and an answer written on several lines is counted once', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [answerLine('m1', 1, 5, [{ type: 'text', text: 'first' }])]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  assert.equal((await scan.work(1000)).read, 1);
  append(file, `${JSON.stringify(answerLine('m1', 2, 5, [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command: 'ls' } }]))}\n`);
  scan.note(['proj']);
  assert.equal((await scan.work(1000)).read, 1);
  assert.equal(count('activity_usage')[0].responses, 1);
  assert.equal(count('activity_usage')[0].output, 5);
  assert.deepEqual(actionsOf(count), [['s1', null, 'Bash', 'ls', 'open']]);
  append(file, `${JSON.stringify(resultLine('a', 3))}\n`);
  scan.note(['proj']);
  await scan.work(1000);
  assert.deepEqual(actionsOf(count), [['s1', null, 'Bash', 'ls', 'ok']]);
});

test('what was read is not read again while the transcript is the same', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(1000);
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 0, left: 0 });
  assert.equal(count('activity_actions').length, 1);
  assert.equal(count('activity_files')[0].stamp.startsWith(`${READ_AS}:`), true);
});

test('a fork is counted without the conversation it was copied from, whichever is read first', async () => {
  const main = id => path.join(dir, 'proj', `${id}.jsonl`);
  const use = (id, command) => [{ type: 'tool_use', id, name: 'Bash', input: { command } }];
  const copied = [answerLine('m1', 1, 5, use('a', 'ls')), resultLine('a', 2)];
  const marker = sessions => ({ type: 'derived-from', v: 1, sessionId: 'fork', sessions });
  const helper = [answerLine('h1', 3, 7, use('h', 'pwd')), resultLine('h', 4)];
  for (const names of [['parent', 'fork'], ['fork', 'parent']]) {
    write(main('parent'), [...copied, answerLine('m2', 5, 11, use('b', 'only in the parent'))]);
    write(main('fork'), [marker([{ id: 'parent', via: 'fork' }]), ...copied, answerLine('m3', 6, 13, use('c', 'only in the fork'))]);
    for (const id of ['parent', 'fork']) write(path.join(dir, 'proj', id, 'subagents', 'agent-ab12.jsonl'), helper);
    // The one read first is the one that changed last.
    names.forEach((id, i) => fs.utimesSync(main(id), new Date(2026, 0, 1, 0, 9 - i), new Date(2026, 0, 1, 0, 9 - i)));
    const { scan, count } = world({ rows: names.map(id => sessionRow(main(id), { sessionId: id })) });
    scan.note();
    assert.equal((await scan.work(1000)).left, 0);
    const commands = count('activity_actions').map(({ sessionId, target }) => `${sessionId}: ${target}`);
    assert.deepEqual(commands.filter(line => !line.endsWith('pwd')).sort(), ['fork: only in the fork', 'parent: ls', 'parent: only in the parent']);
    assert.equal(commands.filter(line => line.endsWith('pwd')).length, 1, 'the copy of a subagent is the same subagent');
    assert.equal(count('activity_usage').reduce((sum, { output }) => sum + output, 0), 5 + 11 + 13 + 7);
  }
});

test('a transcript that says it comes from itself, or from one that is gone, is counted whole', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  write(file, [
    { type: 'derived-from', sessionId: 's1', sessions: [{ id: 's1', via: 'compact' }, { via: 'odd' }] }, { type: 'derived-from', sessionId: 's1' },
    callLine('a', 1), { type: 'derived-from', sessionId: 's1', sessions: [{ id: 'gone', via: 'fork' }] }, answerLine('m1', 2), answerLine('m2', 3),
  ]);
  const { scan, count, errors } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(1000);
  assert.deepEqual(errors, []);
  assert.equal(count('activity_actions').length, 1);
  assert.equal(count('activity_usage')[0].responses, 2);
});

test('a subagent that starts from the conversation of another has its calls counted once', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1, 'ls')]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-aa.jsonl'), [callLine('b', 2, 'pwd')]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-bb.jsonl'), [callLine('b', 2, 'pwd'), callLine('c', 3, 'id')]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(1000);
  assert.deepEqual(count('activity_actions').map(({ target }) => target).sort(), ['id', 'ls', 'pwd']);
});

test('the tokens of the conversation a subagent starts from are counted once too', async () => {
  const use = id => [{ type: 'tool_use', id: `c-${id}`, name: 'Bash', input: { command: id } }];
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [answerLine('m0', 1, 1, use('m0'))]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-aa.jsonl'), [answerLine('m1', 2, 10, use('m1'))]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-bb.jsonl'), [answerLine('m1', 2, 10, use('m1')), answerLine('m2', 3, 100, use('m2'))]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  await scan.work(1000);
  assert.equal(count('activity_usage').reduce((sum, { output }) => sum + output, 0), 111);
  assert.equal(count('activity_usage').reduce((sum, { responses }) => sum + responses, 0), 3);
});

test('the latest transcripts are read first, and what changes now goes before what is left of the past', async () => {
  const file = name => path.join(dir, name, `${name}.jsonl`);
  const at = (name, minute) => { fs.utimesSync(write(file(name), [callLine(name, 1, name)]), new Date(2026, 0, 1, 0, minute), new Date(2026, 0, 1, 0, minute)); };
  at('old', 1);
  at('newer', 3);
  at('middle', 2);
  const row = name => sessionRow(file(name), { sessionId: name, folder: name });
  let clock = 0;
  const { scan, state, count } = world({ rows: ['old', 'newer', 'middle'].map(row), timing: { now: () => clock++ } });
  const read = () => count('activity_actions').map(({ target }) => target);
  scan.note();
  // The clock goes on at each look: a turn of two reads one transcript.
  await scan.work(2);
  assert.deepEqual(read(), ['newer']);
  at('live', 9);
  state.rows = [...state.rows, row('live')];
  scan.note(['live']);
  await scan.work(2);
  assert.deepEqual(read(), ['newer', 'live']);
  assert.equal((await scan.work(1000)).left, 0);
  assert.deepEqual(read(), ['newer', 'live', 'middle', 'old']);
});

test('a line that is half written waits for its end', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const half = JSON.stringify(callLine('b', 2, 'pwd'));
  append(file, half.slice(0, 30));
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(1000);
  assert.equal(count('activity_actions').length, 1);
  append(file, `${half.slice(30)}\n`);
  scan.note();
  await scan.work(1000);
  assert.deepEqual(actionsOf(count).map(([, , , target]) => target), ['ls', 'pwd']);
});

test('a transcript that was replaced by another, or shrank, is read again from its start', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1, 'first one'), callLine('b', 2, 'second one')]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(1000);
  assert.equal(count('activity_actions').length, 2);
  write(file, [{ type: 'summary', note: 'x'.repeat(40) }, callLine('c', 3, 'third one'), callLine('d', 4, 'fourth one'), callLine('e', 5, 'fifth one')]);
  scan.note();
  await scan.work(1000);
  assert.deepEqual(actionsOf(count).map(([, , , target]) => target), ['third one', 'fourth one', 'fifth one']);
  write(file, [callLine('f', 6, 'only')]);
  scan.note();
  await scan.work(1000);
  assert.deepEqual(actionsOf(count).map(([, , , target]) => target), ['only']);
});

test('a project with the index off is not read, nor a session in no project, and the others are', async () => {
  const other = path.join(dir, 'other');
  fs.mkdirSync(other);
  const one = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const two = write(path.join(dir, 'proj', 's2.jsonl'), [callLine('b', 2)]);
  const three = write(path.join(dir, 'proj', 's3.jsonl'), [callLine('c', 3)]);
  const { scan, store, count } = world({
    rows: [sessionRow(one), sessionRow(two, { sessionId: 's2', projectPath: other }), sessionRow(three, { sessionId: 's3', projectPath: null })],
    projects: [{ id: 'p1', root: app }, { id: 'p2', root: other }],
  });
  store.saveSetting('p1', 'index', 'off');
  store.saveSetting('p2', 'cost', 'off');
  scan.note();
  assert.equal((await scan.work(1000)).read, 2, 'the one in no project does not even wait');
  assert.deepEqual(actionsOf(count).map(([sessionId]) => sessionId), ['s2']);
});

test('a session filed under a project is of it, wherever it ran', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { scan, store, count } = world({ rows: [sessionRow(file, { projectPath: path.join(dir, 'elsewhere') })], meta: new Map([['s1', { projectId: 'p1' }]]) });
  store.saveSetting('p1', 'index', 'off');
  scan.note();
  await scan.work(1000);
  assert.deepEqual(count('activity_actions'), []);
});

/** A transcript of more than one part: a call, nine megabytes of other lines, and a call. */
function bigTranscript(file, middle) {
  const filler = JSON.stringify({ type: 'user', timestamp: T(1), message: { content: 'x'.repeat(1000) } });
  const lines = [callLine('first', 1, 'in the first part'), ...Array.from({ length: Math.ceil((9 * 1024 * 1024) / (filler.length + 1)) }, () => filler)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.map(line => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')}\n${middle ?? ''}${JSON.stringify(callLine('last', 2, 'in the second part'))}\n`);
}

test('a transcript is read a part at a time, with a rest after each', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  const { scan, rested, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(60_000);
  assert.deepEqual(actionsOf(count).map(([, , , target]) => target), ['in the first part', 'in the second part']);
  assert.equal(rested.length, 2);
  assert.ok(rested.every(ms => ms >= 0));
});

test('a line longer than a part is read with a longer one', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const long = JSON.stringify({ type: 'user', timestamp: T(1), message: { content: 'y'.repeat(9 * 1024 * 1024) } });
  fs.writeFileSync(file, `${long}\n${JSON.stringify(callLine('after', 2, 'after the long line'))}\n`);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(60_000);
  assert.deepEqual(actionsOf(count).map(([, , , target]) => target), ['after the long line']);
});

test('a transcript forgotten while it is read leaves nothing, and the error is told', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  // The first part is saved; before the second, the session is forgotten.
  const made = world({ rows: [sessionRow(file)], timing: { rest: async () => { made.store.forget(['s1']); } } });
  made.scan.note();
  assert.equal((await made.scan.work(60_000)).read, 1);
  assert.equal(made.errors.length, 1);
  assert.match(String(made.errors[0][2]), /forgotten/);
  for (const table of ['activity_actions', 'activity_sessions', 'activity_files']) assert.deepEqual(made.count(table), [], table);
});

test('an index turned off while a transcript is read stops its reading where it is', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  const made = world({ rows: [sessionRow(file)], timing: { rest: async () => { made.store.saveSetting('p1', 'index', 'off'); } } });
  made.scan.note();
  await made.scan.work(60_000);
  assert.deepEqual(actionsOf(made.count).map(([, , , target]) => target), ['in the first part']);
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
  assert.deepEqual(actionsOf(count).map(([sessionId]) => sessionId), ['s2']);
  assert.equal(state.rows.length, 2);
});

test('the reading takes the time it is given, and what is left waits for the next turn without being listed twice', async () => {
  const files = ['s1', 's2', 's3'].map(id => write(path.join(dir, 'proj', `${id}.jsonl`), [callLine(id, 1)]));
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
    store, getHarness: () => ({ id: 'claude', available: () => false, transcriptPath: row => row.sessionFile }), log: console,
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
  assert.deepEqual(actionsOf(count).map(([sessionId]) => sessionId), ['s1']);
  scan.note();
  scan.note(['a']);
  assert.equal((await scan.work(1000)).read, 1);
  assert.deepEqual(actionsOf(count).map(([sessionId]) => sessionId).sort(), ['s1', 's2']);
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
    id: 'codex', available: () => available, transcriptPath: row => row.sessionFile,
    listFolders: () => ['codex/2026/12'], folderPath: name => path.join(folder, name),
    listTranscripts: (place) => { const names = fs.readdirSync(place); return names.map((name, i) => path.join(place, names[i ^ 1] ?? name)); },
    sessionIdFromPath: file => path.basename(file, '.jsonl').replace(/^rollout-/, ''),
  };
  const parentFile = write(path.join(folder, '2026', '12', 'rollout-thread-a.jsonl'), rollout(null, 'p', 'echo parent'));
  for (const [name, lines] of Object.entries(files)) write(path.join(folder, '2026', '12', `rollout-${name}.jsonl`), lines);
  const listed = rows ?? [sessionRow(parentFile, { sessionId: 'thread-a', folder: 'codex/2026/12', runtime: 'codex' })];
  return world({ rows: listed, harnesses: { codex } });
}

test('the rollouts of Codex\'s subagents, which are in no list, are filed under the thread that started them', async () => {
  const { scan, count } = codexWorld({
    'thread-b': rollout('thread-a', 'b', 'echo child'),
    'thread-c': rollout('thread-b', 'c', 'echo grandchild'),
    'thread-d': rollout('thread-ghost', 'd', 'echo orphan'),
    'thread-e': rollout(null, 'e', 'echo own'),
  });
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 3, left: 0 });
  assert.deepEqual(actionsOf(count).sort(), [
    ['thread-a', 'thread-b', 'Bash', 'echo child', 'ok'], ['thread-a', 'thread-c', 'Bash', 'echo grandchild', 'ok'], ['thread-a', null, 'Bash', 'echo parent', 'ok'],
  ].sort());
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
  id: `msg${n}`, type: 'assistant', seq: n, time_created: Date.parse(T(n)),
  data: { time: { created: Date.parse(T(n)) }, model: { id: 'gpt-5.4' }, tokens: { input: 10, output: 2 }, content: [{ type: 'tool', id, name: 'bash', state: { status: 'completed', input: { command } }, time: {} }] },
});

function opencodeWorld(script) {
  const asked = [];
  const harness = {
    id: 'opencode', available: () => true,
    sessionStamp: ({ sessionId }) => `${sessionId}@${script.stamp}`,
    childSessionIds: id => (id === 'o1' ? ['o1-child'] : []),
    readMessagesSince: (sessionId, cursor) => { asked.push([sessionId, cursor]); return script.answer(sessionId, cursor); },
  };
  const rows = [{ sessionId: 'o1', folder: 'opencode', projectPath: app, runtime: 'opencode', sessionFile: null, aiTitle: null, summary: 'Summary' }];
  return { ...world({ rows, harnesses: { opencode: harness } }), asked };
}

test('a session of OpenCode is read from where the database was read last, with its children', async () => {
  const script = {
    stamp: 't1',
    answer: (sessionId, cursor) => (sessionId === 'o1-child'
      ? { messages: [opencodeMessage(5, 'k1', 'echo child')], cursor: 1, reset: false }
      : { messages: cursor === 0 ? [opencodeMessage(1, 'p1', 'echo one')] : [opencodeMessage(2, 'p2', 'echo two')], cursor: cursor + 1, reset: false }),
  };
  const { scan, count, asked } = opencodeWorld(script);
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  assert.deepEqual(asked, [['o1', 0], ['o1-child', 0]]);
  script.stamp = 't2';
  scan.note();
  assert.deepEqual(await scan.work(1000), { read: 2, left: 0 });
  assert.deepEqual(asked.slice(2), [['o1', 1], ['o1-child', 1]]);
  assert.deepEqual(actionsOf(count).map(([sessionId, agent, , target]) => [sessionId, agent, target]).sort(), [
    ['o1', null, 'echo one'], ['o1', null, 'echo two'], ['o1', 'o1-child', 'echo child'], ['o1', 'o1-child', 'echo child'],
  ].sort());
  assert.equal(count('activity_sessions')[0].title, 'Summary');
  assert.equal(count('activity_sessions')[0].cli, 'opencode');
});

test('a session of OpenCode with fewer messages than were read is read again from its start', async () => {
  const script = { stamp: 't1', answer: (sessionId, cursor) => ({ messages: [opencodeMessage(1, `p${cursor}`, `echo from ${cursor}`)], cursor: cursor + 5, reset: false }) };
  const { scan, count } = opencodeWorld(script);
  scan.note();
  await scan.work(1000);
  script.stamp = 't2';
  script.answer = sessionId => ({ messages: [opencodeMessage(1, `again-${sessionId}`, 'echo again')], cursor: 1, reset: true });
  scan.note();
  await scan.work(1000);
  assert.deepEqual(actionsOf(count).map(([, agent, , target]) => [agent, target]).sort(), [[null, 'echo again'], ['o1-child', 'echo again']].sort());
});
