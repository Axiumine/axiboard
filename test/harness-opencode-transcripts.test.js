// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of harness-opencode.test.js.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { opencode, T0, assistant, user, addSession, addMessage, setEnv, SCHEMA, current } = require('./helpers/harness-opencode-world');

let dir, db;
beforeEach(() => {
  ({ dir, db } = current());
});

test('a failed tool reports its error', () => {
  const entries = opencode.toViewerEntries([{ type: 'assistant', seq: 1, time_created: T0, data: assistant([{ type: 'tool', id: 'call_1', name: 'read', state: { status: 'error', input: { path: '/x' }, error: { type: 'x', message: 'not found' } } }]) }]);
  assert.deepEqual(entries[1].message.content[0], { type: 'tool_result', tool_use_id: 'call_1', content: 'not found', is_error: true });
});

test('a tool still running has no result yet', () => {
  const entries = opencode.toViewerEntries([{ type: 'assistant', seq: 1, time_created: T0, data: assistant([{ type: 'tool', id: 'call_1', name: 'shell', state: { status: 'running', input: { command: 'sleep 9' }, metadata: {} } }]) }]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].message.content[0].type, 'tool_use');
});

test("tool names and inputs are mapped onto Claude's, so tool details render", () => {
  const call = (name, input) => opencode.toViewerEntries([{ type: 'assistant', seq: 1, time_created: T0, data: assistant([{ type: 'tool', id: 'c', name, state: { status: 'running', input } }]) }])[0].message.content[0];

  assert.deepEqual(call('edit', { path: '/a.js', oldString: 'x', newString: 'y', replaceAll: true }), { type: 'tool_use', id: 'c', name: 'Edit', input: { file_path: '/a.js', old_string: 'x', new_string: 'y', replace_all: true } });
  assert.deepEqual(call('write', { path: '/a.js', content: 'z' }).input, { file_path: '/a.js', content: 'z' });
  assert.equal(call('write', { path: '/a.js', content: 'z' }).name, 'Write');
  assert.deepEqual(call('read', { path: '/a.js', offset: 3, limit: 9 }).input, { file_path: '/a.js', offset: 3, limit: 9 });
  assert.equal(call('glob', { pattern: '*.js', path: '/w' }).name, 'Glob');
  assert.deepEqual(call('grep', { pattern: 'x', path: '/w', include: '*.ts' }).input, { pattern: 'x', path: '/w', glob: '*.ts' });
  assert.deepEqual(call('patch', { patchText: '*** Begin Patch' }), { type: 'tool_use', id: 'c', name: 'apply_patch', input: '*** Begin Patch' });
  assert.deepEqual(call('webfetch', { url: 'https://x', format: 'markdown' }).input, { url: 'https://x', prompt: 'markdown' });
  assert.equal(call('websearch', { query: 'q' }).name, 'WebSearch');
  assert.deepEqual(call('subagent', { agent: 'explore', description: 'look', prompt: 'find it' }), { type: 'tool_use', id: 'c', name: 'Task', input: { subagent_type: 'explore', description: 'look', prompt: 'find it' } });
  assert.equal(call('todowrite', { todos: [] }).name, 'TodoWrite');
  assert.deepEqual(call('question', { questions: [{ question: 'q', header: 'h', options: [], multiple: true }] }).input, { questions: [{ question: 'q', header: 'h', options: [], multiSelect: true }] });
  // Sessions imported from 1.x keep their old names and camelCase paths.
  assert.deepEqual(call('bash', { command: 'ls' }), { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'ls' } });
  assert.deepEqual(call('edit', { filePath: '/b.js', oldString: 'a', newString: 'b' }).input, { file_path: '/b.js', old_string: 'a', new_string: 'b' });
  assert.deepEqual(call('list', { path: '/w' }), { type: 'tool_use', id: 'c', name: 'LS', input: { path: '/w' } });
  // Anything else passes through untouched.
  assert.deepEqual(call('mcp_server_tool', { a: 1 }), { type: 'tool_use', id: 'c', name: 'mcp_server_tool', input: { a: 1 } });
});

test("a turn that failed shows its error as an API error, like Claude's", () => {
  const failed = { ...assistant([]), finish: 'error', error: { type: 'provider.free-limit', message: 'Free usage limit reached.' } };
  const entries = opencode.toViewerEntries([{ type: 'assistant', seq: 1, time_created: T0, data: failed }]);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].isApiErrorMessage, true);
  assert.deepEqual(entries[0].message.content, [{ type: 'text', text: 'Free usage limit reached.' }]);
});

test('a shell command the user ran shows as a Bash call with its output', () => {
  const entries = opencode.toViewerEntries([{ type: 'shell', seq: 1, time_created: T0, data: { shellID: 's1', command: 'git status', status: 'completed', exit: 0, output: 'clean', time: { created: T0 } } }]);
  assert.deepEqual(
    entries.map((e) => e.message.content[0].type),
    ['tool_use', 'tool_result'],
  );
  assert.deepEqual(entries[0].message.content[0].input, { command: 'git status' });
  assert.equal(entries[1].message.content[0].content, 'clean');
});

test('scaffolding the CLI adds for the model is not shown', () => {
  const entries = opencode.toViewerEntries([
    { type: 'synthetic', seq: 1, time_created: T0, data: { text: 'context' } },
    { type: 'system', seq: 2, time_created: T0, data: { text: 'reminder' } },
    { type: 'idle', seq: 3, time_created: T0, data: { outcome: 'succeeded' } },
    { type: 'model-switched', seq: 4, time_created: T0, data: {} },
  ]);
  assert.deepEqual(entries, []);
});

test('rows given as stored JSON text are read too', () => {
  const entries = opencode.toViewerEntries([{ type: 'user', seq: 1, time_created: T0, data: JSON.stringify(user('raw')) }]);
  assert.equal(entries[0].message.content[0].text, 'raw');
});

test('readEntriesSince follows a session a message at a time', () => {
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'user', 4, user('one'));
  addMessage('ses_a', 'assistant', 5, assistant([{ type: 'text', text: 'two' }]));
  const row = { sessionId: 'ses_a', runtime: 'opencode' };

  const first = opencode.readEntriesSince(row, 0);
  assert.deepEqual(
    first.entries.map((e) => e.message.content[0].text),
    ['one', 'two'],
  );
  assert.equal(first.cursor, 5);
  assert.equal(first.reset, false);

  addMessage('ses_a', 'idle', 6, { outcome: 'succeeded' });
  addMessage('ses_a', 'user', 7, user('three'));
  const next = opencode.readEntriesSince(row, first.cursor);
  assert.deepEqual(
    next.entries.map((e) => e.message.content[0].text),
    ['three'],
  );
  assert.equal(next.cursor, 7);

  assert.deepEqual(opencode.readEntriesSince(row, next.cursor).entries, []);
  assert.equal(opencode.readEntriesSince(row, next.cursor).cursor, 7);
});

test('an assistant message still being written is left for the next read', () => {
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'user', 1, user('go'));
  addMessage('ses_a', 'assistant', 2, assistant([{ type: 'text', text: 'partial' }], false));
  const read = opencode.readEntriesSince({ sessionId: 'ses_a' }, 0);
  assert.deepEqual(
    read.entries.map((e) => e.message.content[0].text),
    ['go'],
  );
  assert.equal(read.cursor, 1);
});

test('an unfinished assistant message followed by more conversation is not waited for', () => {
  // OpenCode records no end for a step cut short by a shutdown. Once the
  // conversation has moved on, that message will never complete.
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'assistant', 1, assistant([{ type: 'text', text: 'cut short' }], false));
  addMessage('ses_a', 'user', 2, user('again'));
  const read = opencode.readEntriesSince({ sessionId: 'ses_a' }, 0);
  assert.deepEqual(
    read.entries.map((e) => e.message.content[0].text),
    ['cut short', 'again'],
  );
  assert.equal(read.cursor, 2);
});

test('a cursor past the end starts over', () => {
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'user', 1, user('only'));
  const read = opencode.readEntriesSince({ sessionId: 'ses_a' }, 50);
  assert.equal(read.reset, true);
  assert.equal(read.entries.length, 1);
  assert.equal(read.cursor, 1);
});

test("parts stored as rows come before the message's inline content", () => {
  addSession({ id: 'ses_a' });
  const msgId = addMessage('ses_a', 'assistant', 1, assistant([{ type: 'text', text: 'inline' }]));
  db.prepare(
    `INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data)
    VALUES (?, 'ses_a', 0, 'text', NULL, ?, ?, ?)`,
  ).run(msgId, T0, T0, JSON.stringify({ type: 'text', text: 'from row' }));
  const texts = opencode.readEntriesSince({ sessionId: 'ses_a' }, 0).entries.map((e) => e.message.content[0].text);
  assert.deepEqual(texts, ['from row', 'inline']);
});

test('a new session is matched once OpenCode has created it under the chosen id', () => {
  assert.equal(opencode.needsIdDetection({ isNew: true }), true);
  assert.equal(opencode.needsIdDetection({ isNew: false }), false);
  assert.equal(opencode.readLaunchSignals('ses_new'), null, 'nothing until the first prompt creates the row');
  addSession({ id: 'ses_new' });
  const signals = opencode.readLaunchSignals('ses_new');
  assert.deepEqual(signals, { sessionId: 'ses_new' });
  assert.equal(opencode.matchesLaunch(signals, { tag: 'ses_new' }), true);
  assert.equal(opencode.matchesLaunch(signals, { tag: 'ses_other' }), false);
  assert.equal(opencode.matchesLaunch(null, { tag: 'ses_new' }), false);
});

// --- review fixes ---

test('a 1.x database upgraded to 2.x in place is read without reopening it', () => {
  // OpenCode 2.x migrates the same opencode.db file, so its inode stays put
  // while the app that read it as a 1.x database keeps running.
  const file = path.join(dir, 'upgraded.db');
  const live = new DatabaseSync(file);
  live.exec('CREATE TABLE session (id text PRIMARY KEY)');
  setEnv('OPENCODE_DB', file);
  assert.deepEqual(opencode.listFolders(), []);

  live.exec(SCHEMA);
  live
    .prepare(
      `INSERT INTO session_v2 (id, project_id, slug, directory, version, time_created, time_updated)
    VALUES ('ses_up', 'p1', 's', '/w', '2.3.2', 1, 1)`,
    )
    .run();
  assert.deepEqual(opencode.listFolders(), ['opencode/p1']);
  live.close();
});

test('an unreadable database is an error, not an empty one', () => {
  // Reading "nothing" would tell the indexer the sessions were deleted.
  const broken = path.join(dir, 'broken.db');
  fs.writeFileSync(broken, 'this is not a database, just bytes '.repeat(200));
  setEnv('OPENCODE_DB', broken);
  assert.equal(opencode.available(), true);
  assert.throws(() => opencode.folderExists('opencode/p1'));
  assert.throws(() => opencode.folderStamp('opencode/p1'));
  assert.throws(() => opencode.listSessionStamps('opencode/p1'));
  assert.throws(() => opencode.readEntriesSince({ sessionId: 'ses_a' }, 3));
  // Where "not yet" or "changed" is the safe answer, it is still given.
  assert.equal(opencode.readLaunchSignals('ses_a'), null);
  assert.equal(opencode.sessionStamp({ sessionId: 'ses_a' }), null);
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1'), null);
});

// --- Who calls Axiboard's tools (opencode-caller.js) ---

test('the session that started a subagent, and the folder a session is in, are read without changing anything', () => {
  addSession({ id: 'ses_main', directory: '/Users/demo/app' });
  addSession({ id: 'ses_child', parent: 'ses_main', directory: '/Users/demo/app' });
  db.prepare(
    `INSERT INTO session_v2 (id, project_id, fork_session_id, slug, directory, version, time_created, time_updated)
    VALUES ('ses_fork', 'p1', 'ses_main', 's', '/Users/demo/app/sub', '2.4.1', 1, 1)`,
  ).run();
  assert.equal(opencode.parentSessionId('ses_child'), 'ses_main');
  assert.equal(opencode.parentSessionId('ses_main'), null, 'a main session has none');
  assert.equal(opencode.parentSessionId('ses_fork'), null, 'a fork is not a subagent');
  assert.equal(opencode.parentSessionId('ses_unknown'), null, 'nor has a session that is not there');
  assert.equal(opencode.sessionFolder('ses_fork'), '/Users/demo/app/sub');
  assert.equal(opencode.sessionFolder('ses_unknown'), null);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM session_v2').get().n, 3);
});

test('a database that cannot be read, or is not there, is an error: nobody may guess who calls', () => {
  const broken = path.join(dir, 'broken.db');
  fs.writeFileSync(broken, 'this is not a database, just bytes '.repeat(200));
  setEnv('OPENCODE_DB', broken);
  const unread = (err) => !(err instanceof TypeError);
  assert.throws(() => opencode.parentSessionId('ses_child'), unread);
  assert.throws(() => opencode.sessionFolder('ses_child'), unread);
  setEnv('OPENCODE_DB', path.join(dir, 'none.db'));
  assert.throws(() => opencode.parentSessionId('ses_child'), unread);
  assert.throws(() => opencode.sessionFolder('ses_child'), unread);
});
