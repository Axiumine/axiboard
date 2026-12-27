// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The OpenCode harness where its other tests do not go: a handle that will not close, folders named without their
// prefix, rows and parts of the viewer that are empty or odd, tool calls with no name or result, a cursor that
// means nothing, session rows with missing columns, and a status field that is not UTF-8.
const srcPaths = require('../testing/paths');
const { test, mock, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const opencode = require(srcPaths.file('harnesses/opencode'));

const SCHEMA = `
  CREATE TABLE session_v2 (
    id text PRIMARY KEY, project_id text NOT NULL, workspace_id text, parent_id text,
    fork_session_id text, slug text NOT NULL, directory text NOT NULL, path text, title text,
    version text NOT NULL, time_created integer NOT NULL, time_updated integer NOT NULL,
    time_busy integer, time_idle integer, idle_outcome text, time_archived integer
  );
  CREATE TABLE session_message (
    id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL,
    time_created integer, time_updated integer NOT NULL, data text NOT NULL
  );
  CREATE TABLE session_part (
    message_id text NOT NULL, session_id text NOT NULL, ordinal integer NOT NULL, type text NOT NULL,
    call_id text, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL,
    PRIMARY KEY (message_id, ordinal)
  );
`;
const T0 = Date.parse('2026-11-21T10:00:00.000Z');

let dir, db;
let saved;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-cov-'));
  db = new DatabaseSync(path.join(dir, 'opencode.db'));
  db.exec(SCHEMA);
  saved = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = path.join(dir, 'opencode.db');
});
afterEach(() => {
  mock.restoreAll();
  opencode.closeDb();
  db.close();
  if (saved === undefined) delete process.env.OPENCODE_DB;
  else process.env.OPENCODE_DB = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

function addSession({ id = 'ses_a', project = 'p1', directory = '/work/app', title = null } = {}) {
  db.prepare(
    `INSERT INTO session_v2 (id, project_id, slug, directory, title, version, time_created, time_updated)
    VALUES (?, ?, 'calm-otter', ?, ?, '2.3.2', ?, ?)`,
  ).run(id, project, directory, title, T0, T0 + 5000);
}
let counter = 0;
function addMessage(sessionId, type, seq, data) {
  const id = `msg_${++counter}`;
  db.prepare(
    `INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, sessionId, type, seq, T0 + seq * 1000, T0, JSON.stringify(data));
  return id;
}

// --- the connection and the folder keys ---

test('a handle that will not close does not stop closeDb', () => {
  addSession();
  assert.equal(opencode.folderExists('opencode/p1'), true);
  const close = DatabaseSync.prototype.close;
  mock.method(DatabaseSync.prototype, 'close', function failing() {
    close.call(this);
    throw new Error('busy');
  });
  assert.doesNotThrow(() => opencode.closeDb());
  assert.equal(opencode.folderExists('opencode/p1'), true, 'a new connection opens on the next read');
});

test('a folder is found by its project id with or without the prefix', () => {
  addSession();
  assert.equal(opencode.folderExists('p1'), true);
  assert.equal(opencode.folderExists('opencode/p2'), false);
  assert.equal(opencode.folderStamp('p1'), T0 + 5000 + 1);
  assert.equal(opencode.folderStamp('p2'), 0);
  assert.deepEqual(
    opencode.listSessionStamps('p1').map((s) => s.sessionId),
    ['ses_a'],
  );
});

// --- one session as a row ---

test('a user message with no text is not counted, and the session path is normalized on Windows', () => {
  addSession({ directory: '/work/./app' });
  addMessage('ses_a', 'user', 1, { text: 5 });
  addMessage('ses_a', 'user', 2, { text: ' real question ' });
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: 'win32' });
  let row;
  try {
    row = opencode.readSessionFile('ses_a', 'opencode/p1');
  } finally {
    Object.defineProperty(process, 'platform', platform);
  }
  assert.equal(row.summary, 'real question');
  assert.equal(row.messageCount, 1);
  assert.equal(row.projectPath, '/work/app');
  assert.equal(row.modified, new Date(T0 + 2000).toISOString());
});

test('a message with no time leaves the session modified when it was last updated', () => {
  addSession();
  const id = addMessage('ses_a', 'user', 1, { text: 'hello' });
  db.prepare('UPDATE session_message SET time_created = NULL WHERE id = ?').run(id);
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1').modified, new Date(T0 + 5000).toISOString());
});

test('a message made only of part rows has the text of those parts, whatever its own content is', () => {
  addSession();
  addMessage('ses_a', 'user', 1, { text: 'ask' });
  const id = addMessage('ses_a', 'assistant', 2, { time: { created: T0, completed: T0 + 1 }, content: 'not a list' });
  db.prepare(
    `INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data)
    VALUES (?, 'ses_a', 0, 'text', NULL, ?, ?, ?)`,
  ).run(id, T0, T0, JSON.stringify({ type: 'text', text: 'from a row' }));
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1').textContent, 'ask\nfrom a row');
});

// --- the viewer ---

const texts = (entries) => entries.map((e) => e.message.content[0]);

test('rows that are empty, or whose data is an object, null or not JSON, give what they hold', () => {
  const out = opencode.toViewerEntries([
    null,
    undefined,
    { type: 'user', seq: 1, time_created: T0, data: { text: 'from an object' } },
    { type: 'user', seq: 2, time_created: T0, data: null },
    { type: 'user', seq: 3, time_created: T0, data: 'not json' },
    { type: 'user', seq: 4, data: '{"text":"no time"}' },
    { type: 'user', seq: 5, data: '{}' },
    { type: 'assistant', seq: 6, time_created: T0, data: { content: 'not a list' } },
  ]);
  assert.deepEqual(
    texts(out).map((c) => c.text),
    ['from an object', 'no time'],
  );
  assert.equal(out[0].timestamp, new Date(T0).toISOString());
  assert.equal(out[1].timestamp, null);
  assert.deepEqual(opencode.toViewerEntries(null), []);
});

test('a shell record with no id, command or output still has its call and result', () => {
  const [call, result] = opencode.toViewerEntries([{ type: 'shell', seq: 9, time_created: T0, data: { status: 'completed', exit: 0 } }]);
  assert.deepEqual(call.message.content[0], { type: 'tool_use', id: 'shell-9', name: 'Bash', input: { command: '' } });
  assert.deepEqual(result.message.content[0], { type: 'tool_result', tool_use_id: 'shell-9', content: '', is_error: false });
});

test('tool calls with no name, input or id, and results that are not text, are shown as they are', () => {
  const out = opencode.toViewerEntries([
    {
      type: 'assistant',
      seq: 1,
      time_created: T0,
      data: {
        content: [
          null,
          { type: 'tool', state: { status: 'completed', content: 'plain' } },
          { type: 'tool', name: 'patch', state: { status: 'completed', input: {}, content: { not: 'a list' } } },
          { type: 'tool', name: 'apply_patch', state: { status: 'error', input: {}, error: {}, content: [{ type: 'text', text: 'a' }, { type: 'image' }, null] } },
          { type: 'tool', id: 'c1', name: 'bash', state: { status: 'error', input: 'raw', error: { message: 'failed' } } },
          { type: 'tool', name: 'bash', state: { status: 'completed', input: {} } },
          { type: 'tool', name: 'bash', state: { status: 'running', input: {} } },
        ],
      },
    },
  ]);
  assert.deepEqual(texts(out), [
    { type: 'tool_use', id: null, name: 'tool', input: '' },
    { type: 'tool_result', tool_use_id: null, content: 'plain', is_error: false },
    { type: 'tool_use', id: null, name: 'apply_patch', input: '' },
    { type: 'tool_result', tool_use_id: null, content: '', is_error: false },
    { type: 'tool_use', id: null, name: 'apply_patch', input: '' },
    { type: 'tool_result', tool_use_id: null, content: 'a', is_error: true },
    { type: 'tool_use', id: 'c1', name: 'bash', input: 'raw' },
    { type: 'tool_result', tool_use_id: 'c1', content: 'failed', is_error: true },
    { type: 'tool_use', id: null, name: 'Bash', input: {} },
    { type: 'tool_result', tool_use_id: null, content: '', is_error: false },
    { type: 'tool_use', id: null, name: 'Bash', input: {} },
  ]);
});

test('a cursor that is negative or not a number starts at the beginning, and a session with no message reads nothing', () => {
  addSession();
  addMessage('ses_a', 'user', 1, { text: 'one' });
  for (const cursor of [-3, NaN]) {
    const read = opencode.readEntriesSince({ sessionId: 'ses_a' }, cursor);
    assert.deepEqual(
      texts(read.entries).map((c) => c.text),
      ['one'],
    );
    assert.equal(read.reset, false);
  }
  assert.deepEqual(opencode.readEntriesSince({ sessionId: 'ses_none' }, 0), { entries: [], cursor: 0, reset: false });
});

// --- the title and the status ---

test('a terminal title that is not "OC | name" has no session title', () => {
  assert.equal(opencode.titleFromTerminal('OpenCode'), null);
  assert.equal(opencode.titleFromTerminal(undefined), null);
  assert.equal(opencode.titleFromTerminal('OC |   Fix the login  '), 'Fix the login');
});

test('a status field that is not UTF-8 is dropped, and the message falls back to the state', () => {
  const report = opencode.parseStatusReport('state=blocked:id=ses_a:kind=question:title=/w==:msg=/w==');
  assert.equal(report.title, null);
  assert.equal(report.message, 'Input needs response');
});

// --- a question waiting for its answer ---

test('a message that asks a question is sent as far as the question while it waits, and nothing of it twice', () => {
  addSession();
  addMessage('ses_a', 'user', 1, { text: 'go' });
  const text = (value) => ({ type: 'text', text: value });
  const ask = (state) => ({ type: 'tool', id: 'q1', name: 'question', state: { input: { questions: [] }, ...state } });
  const asked = [text('first'), ask({ status: 'running' })];
  // Without `completed`, the message is still being written.
  const written = (content, completed) => ({ time: { created: T0, completed }, content });
  const id = addMessage('ses_a', 'assistant', 2, written(asked));
  const update = (data) => db.prepare('UPDATE session_message SET data = ? WHERE id = ?').run(JSON.stringify(data), id);
  const blocks = (read) => read.entries.map((e) => e.message.content[0]).map((b) => b.text ?? `${b.type}:${b.id ?? b.tool_use_id}`);
  const row = { sessionId: 'ses_a' };

  const first = opencode.readEntriesSince(row, 0);
  assert.deepEqual(blocks(first), ['go', 'first', 'tool_use:q1']);
  const same = opencode.readEntriesSince(row, first.cursor);
  assert.deepEqual([blocks(same), same.cursor], [[], first.cursor]);

  // Answered, the message still being written: its result only.
  const answered = ask({ status: 'completed', content: 'yes' });
  update(written([text('first'), answered, text('then')]));
  const result = opencode.readEntriesSince(row, first.cursor);
  assert.deepEqual([blocks(result), result.cursor], [['tool_result:q1'], first.cursor]);

  // A second question in the same message: what is between the two goes with it.
  const second = { ...ask({ status: 'running' }), id: 'q2' };
  update(written([text('first'), answered, text('then'), second]));
  const more = opencode.readEntriesSince(row, first.cursor);
  assert.deepEqual(blocks(more), ['tool_result:q1', 'then', 'tool_use:q2']);

  update(written([text('first'), answered, text('then'), { ...second, state: { ...second.state, status: 'error' } }, text('end')], T0 + 1));
  const done = opencode.readEntriesSince(row, more.cursor);
  assert.deepEqual([blocks(done), done.cursor], [['tool_result:q1', 'tool_result:q2', 'end'], 2]);
  assert.equal(opencode.readEntriesSince(row, 2).entries.length, 0);
  // A session rewritten shorter starts over, with nothing taken as sent.
  const over = opencode.readEntriesSince(row, 50.002);
  assert.deepEqual([over.reset, blocks(over).slice(0, 2)], [true, ['go', 'first']]);
});

test('the question of a message still being written is found as open, until it has its answer', async () => {
  const { readOpenQuestion } = require(srcPaths.file('open-question-read'));
  addSession();
  addMessage('ses_a', 'user', 1, { text: 'go' });
  const input = { questions: [{ question: 'Which one?', header: 'H', options: [] }] };
  const written = (status) => ({ time: { created: T0 }, content: [{ type: 'tool', id: 'q1', name: 'question', state: { status, input, content: 'yes' } }] });
  const id = addMessage('ses_a', 'assistant', 2, written('running'));
  const read = () => readOpenQuestion(opencode, { sessionId: 'ses_a' }, T0, '');
  assert.deepEqual((await read()).question, { callId: 'q1', text: 'Which one?', more: 0, at: T0 });
  db.prepare('UPDATE session_message SET data = ? WHERE id = ?').run(JSON.stringify(written('completed')), id);
  assert.equal((await read()).question, null);
});

test('the mark of the messages changes when one is added or written again, part rows too', () => {
  addSession();
  const marks = [opencode.messagesStamp({ sessionId: 'ses_a' })];
  const changed = () => {
    const mark = opencode.messagesStamp({ sessionId: 'ses_a' });
    assert.ok(!marks.includes(mark), mark);
    marks.push(mark);
  };
  const id = addMessage('ses_a', 'assistant', 1, { content: [] });
  changed();
  // A question is a part written into the message that is already there.
  db.prepare('UPDATE session_message SET time_updated = ? WHERE id = ?').run(T0 + 1, id);
  changed();
  db.prepare(
    `INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data)
    VALUES (?, 'ses_a', 0, 'text', NULL, ?, ?, '{}')`,
  ).run(id, T0, T0);
  changed();
  db.prepare("UPDATE session_part SET time_updated = ? WHERE session_id = 'ses_a'").run(T0 + 2);
  changed();
  db.exec('DROP TABLE session_part');
  assert.equal(opencode.messagesStamp({ sessionId: 'ses_a' }), `1:${T0 + 1}`);
});

test('a message being written with no list of parts asks nothing', () => {
  addSession();
  addMessage('ses_a', 'assistant', 1, { time: { created: T0 } });
  assert.deepEqual(opencode.readEntriesSince({ sessionId: 'ses_a' }, 0).entries, []);
});

test('a first prompt that starts with a dash is given as one argument, or OpenCode reads it as a flag', () => {
  assert.deepEqual(opencode.buildLaunchArgs({ sessionId: 'ses_x', isNew: true, options: { initialPrompt: '- fix the login=now' } }), ['--session', 'ses_x', '--prompt=- fix the login=now']);
});
