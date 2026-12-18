// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Side questions (/btw): Claude Code keeps what was asked only in its prompt
// history. src/main/side-questions.ts reads them there, and the session reads
// (src/main/ipc/sessions.ts) add them to a session's entries.
//
//   node testing/run-node-tests.mjs test/side-questions.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { sideQuestionReader } = require(paths.file('src/main/side-questions'));
const sessions = require(paths.file('src/main/ipc/sessions'));

const AT = Date.UTC(2026, 0, 2, 10, 0, 0);
const line = (display, sessionId = 's1', timestamp = AT) => `${JSON.stringify({ display, sessionId, timestamp, project: '/work' })}\n`;

function historyFile(t, content) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-btw-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'history.jsonl');
  if (content !== undefined) fs.writeFileSync(file, content);
  return file;
}

test('reads the side questions of a session, and what is asked later', (t) => {
  const file = historyFile(t, [
    line('/btw what is a cursor?'),
    line('/btw'),
    line('Fix the /btw page'),
    line('/btw another session', 's2'),
    'not json "/btw \n',
  ].join(''));
  const read = sideQuestionReader(file);
  const first = { type: 'side-question', uuid: `btw:${AT}`, timestamp: '2026-01-02T10:00:00.000Z', question: 'what is a cursor?' };
  assert.deepEqual(read('s1'), [first]);
  fs.appendFileSync(file, line('/btw and an offset?\nin short', 's1', AT + 1000));
  assert.deepEqual(read('s1').map((e) => e.question), ['what is a cursor?', 'and an offset?\nin short']);
  assert.deepEqual(read('s3'), []);
});

test('no history file means no side questions', (t) => {
  assert.deepEqual(sideQuestionReader(historyFile(t))('s1'), []);
});

test('once a session has been read, says when a side question is asked, and not for other prompts', async (t) => {
  const file = historyFile(t, line('/btw old one'));
  let calls = 0;
  const read = sideQuestionReader(file, () => { calls++; }, 20);
  t.after(read.stop);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 150));
  read('s1');
  await wait();
  fs.appendFileSync(file, line('just a prompt'));
  await wait();
  assert.equal(calls, 0);
  fs.appendFileSync(file, line('/btw new one', 's1', AT + 5));
  await wait();
  assert.equal(calls, 1);
});

test('a saved answer goes with its question, and its arrival is told', async (t) => {
  const file = historyFile(t, line('/btw why?'));
  const answers = path.join(path.dirname(file), 'btw-answers.jsonl');
  let calls = 0;
  const read = sideQuestionReader(file, () => { calls++; }, 20, () => answers);
  t.after(read.stop);
  assert.equal(read('s1')[0].answer, undefined);
  await new Promise((resolve) => setTimeout(resolve, 100));
  fs.writeFileSync(answers, `${JSON.stringify({ sessionId: 's1', askedAt: new Date(AT).toISOString(), answer: 'Because.' })}\n`);
  await new Promise((resolve) => setTimeout(resolve, 150));
  assert.equal(calls, 1);
  assert.equal(read('s1')[0].answer, 'Because.');
});

test('the tail and the later reads of a session carry its side questions', async () => {
  const handlers = {};
  const aside = { type: 'side-question', uuid: 'btw:1', timestamp: '2026-01-02T10:00:00.000Z', question: 'why?' };
  const message = { type: 'user', message: { content: 'hi' } };
  sessions.register({ handle: (name, fn) => { handlers[name] = fn; }, on: () => {} }, {
    getCachedSession: (id) => (id === 's1' ? { runtime: 'claude' } : null),
    dbModule: { database: memoryDatabase() },
    log: { error: () => {} },
    transcripts: {
      since: async () => ({ entries: [message], cursor: 9, reset: false }),
      tail: async () => ({ entries: [message], before: 0, earlier: 0, cursor: 9 }),
    },
    sideQuestions: (id) => (id === 's1' ? [aside] : []),
  });
  assert.deepEqual(await handlers['read-session-tail'](null, 's1', 5), { entries: [message, aside], before: 0, earlier: 0, cursor: 9 });
  assert.deepEqual(await handlers['read-session-entries'](null, 's1', 3), { entries: [message, aside], cursor: 9, reset: false });
});
