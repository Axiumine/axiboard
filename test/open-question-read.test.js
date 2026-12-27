// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open-question-read.ts: whether the agent of a transcript still waits on a question, and how little of a file is read
// to know it.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { openQuestionOf, readOpenQuestion } = require(srcPaths.file('open-question-read'));

const AT = Date.parse('2026-11-21T10:00:00.000Z');
const time = (seconds) => new Date(AT + seconds * 1000).toISOString();
const entry = (type, content, extra = {}) => ({ type, uuid: `${type}-${JSON.stringify(content).length}`, timestamp: time(0), message: { role: type, content }, ...extra });
const says = (type, text, extra) => entry(type, [{ type: 'text', text }], extra);
const question = (text) => ({ question: text, header: 'H', options: [{ label: 'Yes' }], multiSelect: false });
const call = (name, id, input, extra) => entry('assistant', [{ type: 'tool_use', id, name, input }], extra);
const asks = (id = 'q1', texts = ['Which one?'], extra = {}) => call('AskUserQuestion', id, { questions: texts.map(question) }, extra);
const result = (id, text, isError = false) => entry('user', [{ type: 'tool_result', tool_use_id: id, content: text, is_error: isError }]);
const found = (callId = 'q1', more = 0, text = 'Which one?') => ({ callId, text, more, at: AT });

test('a question with no result and nothing said after it is open, with how many others its call asks', () => {
  assert.deepEqual(openQuestionOf([says('user', 'go'), asks()], AT), found());
  assert.deepEqual(openQuestionOf([asks('q1', ['Which one?', 'And then?', 'Sure?'])], AT), found('q1', 2));
  // Other calls of the same answer, and a task's notice, say nothing about it.
  const notice = says('user', '<task-notification><summary>Done</summary></task-notification>');
  assert.deepEqual(openQuestionOf([asks(), call('Read', 'r1', {}), result('r1', 'x'), notice], AT), found());
});

test('an answered, cancelled or left behind question is not', () => {
  assert.equal(openQuestionOf([asks(), result('q1', 'User has answered your questions: "Which one?"="Yes".')], AT), null);
  assert.equal(openQuestionOf([asks(), result('q1', 'rejected', true)], AT), null);
  const goingOn = [says('user', 'never mind'), says('assistant', 'I go on'), says('user', '<command-name>/clear</command-name>'), says('user', 'This session is being continued from a previous conversation', { isCompactSummary: true })];
  for (const after of goingOn) assert.equal(openQuestionOf([asks(), after], AT), null, after.message.content[0].text);
  // Only the latest call counts.
  assert.equal(openQuestionOf([asks('q1'), asks('q2'), result('q2', 'x', true)], AT), null);
});

test('one asked before the session was opened is not of this run', () => {
  assert.deepEqual(openQuestionOf([asks()], AT + 1000), found());
  assert.equal(openQuestionOf([asks()], AT + 1001), null);
  assert.equal(openQuestionOf([asks('q1', ['Which one?'], { timestamp: undefined })], 0), null);
});

test("a subagent's lines are left out, and so is input that cannot be read", () => {
  const side = { isSidechain: true };
  assert.equal(openQuestionOf([asks('q1', ['Which one?'], side)], AT), null);
  assert.deepEqual(openQuestionOf([asks(), says('assistant', 'subagent', side)], AT), found());
  assert.equal(openQuestionOf([call('AskUserQuestion', 'q1', { questions: [] })], AT), null);
  assert.equal(openQuestionOf([call('AskUserQuestion', 'q1', 'nothing')], AT), null);
  assert.equal(openQuestionOf([says('assistant', 'no question')], AT), null);
});

/** A transcript file of these entries, and the CLI that writes it, which counts the entries it is given. */
function transcript(t, entries) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-question-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session.jsonl');
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  const reads = [];
  const harness = {
    transcriptPath: () => file,
    toViewerEntries: (list) => {
      reads.push(list.length);
      return list;
    },
  };
  return { file, harness, reads };
}

/** A tool call and a result too large for the first window at the end of a file. */
const long = (id) => [call('Read', id, {}), result(id, 'o'.repeat(300 * 1024))];

test('a file is read from its end, and not again while it is as it was', async (t) => {
  const { file, harness, reads } = transcript(t, [says('user', 'go'), asks()]);
  const first = await readOpenQuestion(harness, {}, AT, '');
  assert.deepEqual(first.question, found());
  assert.deepEqual(await readOpenQuestion(harness, {}, AT, first.stamp), { stamp: first.stamp });
  assert.equal(reads.length, 1);
  fs.appendFileSync(file, `${JSON.stringify(result('q1', 'x', true))}\n`);
  const next = await readOpenQuestion(harness, {}, AT, first.stamp);
  assert.equal(next.question, null);
  assert.notEqual(next.stamp, first.stamp);
});

test('a window with tool calls only is widened, one with an answer to it is not', async (t) => {
  const busy = transcript(t, [says('user', 'go'), asks(), ...long('r1')]);
  assert.deepEqual((await readOpenQuestion(busy.harness, {}, AT, '')).question, found());
  assert.equal(busy.reads.length, 2, 'the first window has nothing that tells, the next is the whole file');
  const spoke = transcript(t, [asks(), ...long('r1'), ...long('r2'), ...long('r3'), says('assistant', 'done')]);
  assert.equal((await readOpenQuestion(spoke.harness, {}, AT, '')).question, null);
  assert.equal(spoke.reads.length, 1);
  assert.ok(spoke.reads[0] < 8, 'the start of the file is not read');
});

test('a window that does not reach the start of the file answers when it holds a question', async (t) => {
  const { harness, reads } = transcript(t, [...long('r0'), says('user', 'go'), asks()]);
  assert.deepEqual((await readOpenQuestion(harness, {}, AT, '')).question, found());
  assert.ok(reads[0] < 4);
});

test('a CLI with a database is asked for its entries, and no file is looked for', async () => {
  const harness = {
    transcriptPath: () => {
      throw new Error('no file');
    },
    toViewerEntries: () => {
      throw new Error('already viewer entries');
    },
    readEntriesSince: (row, cursor) => ({ entries: row.sessionId === 'ses_1' && cursor === 0 ? [asks()] : [], cursor: 1, reset: false }),
  };
  assert.deepEqual(await readOpenQuestion(harness, { sessionId: 'ses_1' }, AT, ''), { stamp: '', question: found() });
});

test('a database is not read again while the mark of its messages is the same', async () => {
  let mark = '1:5';
  let reads = 0;
  const harness = {
    messagesStamp: (row) => `${row.sessionId} ${mark}`,
    readEntriesSince: () => {
      reads++;
      return { entries: [asks()], cursor: 1, reset: false };
    },
  };
  const read = (stamp) => readOpenQuestion(harness, { sessionId: 'ses_1' }, AT, stamp);
  const first = await read('');
  assert.deepEqual(first, { stamp: 'ses_1 1:5', question: found() });
  assert.deepEqual(await read(first.stamp), { stamp: first.stamp });
  mark = '1:9';
  assert.deepEqual(await read(first.stamp), { stamp: 'ses_1 1:9', question: found() });
  assert.equal(reads, 2);
});

test('a transcript that is not there fails the read', async () => {
  const harness = { transcriptPath: () => path.join(os.tmpdir(), 'open-question-none', 'x.jsonl'), toViewerEntries: (list) => list };
  await assert.rejects(readOpenQuestion(harness, {}, AT, ''), /ENOENT/);
});
