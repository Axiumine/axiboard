// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reading of the transcripts in the worker (src/main/activity/scan.ts): what
// is read when, from where, and what is left alone.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { T, write, callLine, world, sessionRow, append, actionsOf, bigTranscript, current } = require('./helpers/activity-scan-world');

let dir, app;
beforeEach(() => {
  ({ dir, app } = current());
});
const { READ_AS } = require(paths.file('src/main/activity/sources'));
const resultLine = (id, n, isError = false) => ({ type: 'user', timestamp: T(n), message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'x', ...(isError && { is_error: true }) }] } });
const answerLine = (id, n, output = 5, content = []) => ({
  type: 'assistant',
  timestamp: T(n),
  message: { id, model: 'claude-opus-4-5', usage: { input_tokens: 1, output_tokens: output }, content },
});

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
  assert.deepEqual(
    actionsOf(count).sort(),
    [
      ['s1', 'ab12', 'Bash', 'pwd', 'error'],
      ['s1', 'cd34', 'Bash', 'id', 'open'],
      ['s1', null, 'Bash', 'ls', 'ok'],
    ].sort(),
  );
  assert.deepEqual(
    count('activity_sessions').map(({ sessionId, cli, title, projectPath }) => [sessionId, cli, title, projectPath]),
    [['s1', 'claude', 'A title', app]],
  );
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
  const main = (id) => path.join(dir, 'proj', `${id}.jsonl`);
  const use = (id, command) => [{ type: 'tool_use', id, name: 'Bash', input: { command } }];
  const copied = [answerLine('m1', 1, 5, use('a', 'ls')), resultLine('a', 2)];
  const marker = (sessions) => ({ type: 'derived-from', v: 1, sessionId: 'fork', sessions });
  const helper = [answerLine('h1', 3, 7, use('h', 'pwd')), resultLine('h', 4)];
  for (const names of [
    ['parent', 'fork'],
    ['fork', 'parent'],
  ]) {
    write(main('parent'), [...copied, answerLine('m2', 5, 11, use('b', 'only in the parent'))]);
    write(main('fork'), [marker([{ id: 'parent', via: 'fork' }]), ...copied, answerLine('m3', 6, 13, use('c', 'only in the fork'))]);
    for (const id of ['parent', 'fork']) write(path.join(dir, 'proj', id, 'subagents', 'agent-ab12.jsonl'), helper);
    // The one read first is the one that changed last.
    names.forEach((id, i) => fs.utimesSync(main(id), new Date(2026, 0, 1, 0, 9 - i), new Date(2026, 0, 1, 0, 9 - i)));
    const { scan, count } = world({ rows: names.map((id) => sessionRow(main(id), { sessionId: id })) });
    scan.note();
    assert.equal((await scan.work(1000)).left, 0);
    const commands = count('activity_actions').map(({ sessionId, target }) => `${sessionId}: ${target}`);
    assert.deepEqual(commands.filter((line) => !line.endsWith('pwd')).sort(), ['fork: only in the fork', 'parent: ls', 'parent: only in the parent']);
    assert.equal(commands.filter((line) => line.endsWith('pwd')).length, 1, 'the copy of a subagent is the same subagent');
    assert.equal(
      count('activity_usage').reduce((sum, { output }) => sum + output, 0),
      5 + 11 + 13 + 7,
    );
  }
});

test('a transcript that says it comes from itself, or from one that is gone, is counted whole', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  write(file, [{ type: 'derived-from', sessionId: 's1', sessions: [{ id: 's1', via: 'compact' }, { via: 'odd' }] }, { type: 'derived-from', sessionId: 's1' }, callLine('a', 1), { type: 'derived-from', sessionId: 's1', sessions: [{ id: 'gone', via: 'fork' }] }, answerLine('m1', 2), answerLine('m2', 3)]);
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
  assert.deepEqual(
    count('activity_actions')
      .map(({ target }) => target)
      .sort(),
    ['id', 'ls', 'pwd'],
  );
});

test('the tokens of the conversation a subagent starts from are counted once too', async () => {
  const use = (id) => [{ type: 'tool_use', id: `c-${id}`, name: 'Bash', input: { command: id } }];
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [answerLine('m0', 1, 1, use('m0'))]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-aa.jsonl'), [answerLine('m1', 2, 10, use('m1'))]);
  write(path.join(dir, 'proj', 's1', 'subagents', 'agent-bb.jsonl'), [answerLine('m1', 2, 10, use('m1')), answerLine('m2', 3, 100, use('m2'))]);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  await scan.work(1000);
  assert.equal(
    count('activity_usage').reduce((sum, { output }) => sum + output, 0),
    111,
  );
  assert.equal(
    count('activity_usage').reduce((sum, { responses }) => sum + responses, 0),
    3,
  );
});

test('the latest transcripts are read first, and what changes now goes before what is left of the past', async () => {
  const file = (name) => path.join(dir, name, `${name}.jsonl`);
  const at = (name, minute) => {
    fs.utimesSync(write(file(name), [callLine(name, 1, name)]), new Date(2026, 0, 1, 0, minute), new Date(2026, 0, 1, 0, minute));
  };
  at('old', 1);
  at('newer', 3);
  at('middle', 2);
  const row = (name) => sessionRow(file(name), { sessionId: name, folder: name });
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
  assert.deepEqual(
    actionsOf(count).map(([, , , target]) => target),
    ['ls', 'pwd'],
  );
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
  assert.deepEqual(
    actionsOf(count).map(([, , , target]) => target),
    ['third one', 'fourth one', 'fifth one'],
  );
  write(file, [callLine('f', 6, 'only')]);
  scan.note();
  await scan.work(1000);
  assert.deepEqual(
    actionsOf(count).map(([, , , target]) => target),
    ['only'],
  );
});

test('a project with the index off is not read, nor a session in no project, and the others are', async () => {
  const other = path.join(dir, 'other');
  fs.mkdirSync(other);
  const one = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const two = write(path.join(dir, 'proj', 's2.jsonl'), [callLine('b', 2)]);
  const three = write(path.join(dir, 'proj', 's3.jsonl'), [callLine('c', 3)]);
  const { scan, store, count } = world({
    rows: [sessionRow(one), sessionRow(two, { sessionId: 's2', projectPath: other }), sessionRow(three, { sessionId: 's3', projectPath: null })],
    projects: [
      { id: 'p1', root: app },
      { id: 'p2', root: other },
    ],
  });
  store.saveSetting('p1', 'index', 'off');
  store.saveSetting('p2', 'cost', 'off');
  scan.note();
  assert.equal((await scan.work(1000)).read, 2, 'the one in no project does not even wait');
  assert.deepEqual(
    actionsOf(count).map(([sessionId]) => sessionId),
    ['s2'],
  );
});

test('a session filed under a project is of it, wherever it ran', async () => {
  const file = write(path.join(dir, 'proj', 's1.jsonl'), [callLine('a', 1)]);
  const { scan, store, count } = world({ rows: [sessionRow(file, { projectPath: path.join(dir, 'elsewhere') })], meta: new Map([['s1', { projectId: 'p1' }]]) });
  store.saveSetting('p1', 'index', 'off');
  scan.note();
  await scan.work(1000);
  assert.deepEqual(count('activity_actions'), []);
});

test('a transcript is read a part at a time, with a rest after each', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  const { scan, rested, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(60_000);
  assert.deepEqual(
    actionsOf(count).map(([, , , target]) => target),
    ['in the first part', 'in the second part'],
  );
  assert.equal(rested.length, 2);
  assert.ok(rested.every((ms) => ms >= 0));
});

test('a line longer than a part is read with a longer one', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const long = JSON.stringify({ type: 'user', timestamp: T(1), message: { content: 'y'.repeat(9 * 1024 * 1024) } });
  fs.writeFileSync(file, `${long}\n${JSON.stringify(callLine('after', 2, 'after the long line'))}\n`);
  const { scan, count } = world({ rows: [sessionRow(file)] });
  scan.note();
  await scan.work(60_000);
  assert.deepEqual(
    actionsOf(count).map(([, , , target]) => target),
    ['after the long line'],
  );
});

test('a transcript forgotten while it is read leaves nothing, and the error is told', async () => {
  const file = path.join(dir, 'proj', 's1.jsonl');
  bigTranscript(file);
  // The first part is saved; before the second, the session is forgotten.
  const made = world({
    rows: [sessionRow(file)],
    timing: {
      rest: async () => {
        made.store.forget(['s1']);
      },
    },
  });
  made.scan.note();
  assert.equal((await made.scan.work(60_000)).read, 1);
  assert.equal(made.errors.length, 1);
  assert.match(String(made.errors[0][2]), /forgotten/);
  for (const table of ['activity_actions', 'activity_sessions', 'activity_files']) assert.deepEqual(made.count(table), [], table);
});
