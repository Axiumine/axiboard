// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { opencode, setEnv, addSession, T0, SCHEMA, addMessage, user, assistant, current } = require('./helpers/harness-opencode-world');

let dir, dbFile, db;
beforeEach(() => {
  ({ dir, dbFile, db } = current());
});

// --- identity and layout ---

test('identity: OpenCode, namespaced folders, one session per directory', () => {
  assert.equal(opencode.id, 'opencode');
  assert.equal(opencode.label, 'OpenCode');
  assert.equal(opencode.binary, 'opencode');
  assert.equal(opencode.folderPrefix, 'opencode/');
  assert.equal(opencode.groupsByProject, false);
});

test('the database is OPENCODE_DB when it is absolute', () => {
  assert.equal(opencode.dbPath(), dbFile);
  assert.equal(opencode.sessionsRoot(), dir);
});

test('a relative OPENCODE_DB is a file name in the data folder', () => {
  setEnv('XDG_DATA_HOME', '/data');
  setEnv('OPENCODE_DB', 'other.db');
  assert.equal(opencode.dbPath(), path.join('/data', 'opencode', 'other.db'));
});

test('without OPENCODE_DB the database follows XDG_DATA_HOME, then ~/.local/share', () => {
  setEnv('OPENCODE_DB', undefined);
  setEnv('XDG_DATA_HOME', '/data');
  assert.equal(opencode.dbPath(), path.join('/data', 'opencode', 'opencode.db'));
  setEnv('XDG_DATA_HOME', undefined);
  assert.equal(opencode.dbPath(), path.join(os.homedir(), '.local', 'share', 'opencode', 'opencode.db'));
});

test('available() is whether the database file exists', () => {
  assert.equal(opencode.available(), true);
  setEnv('OPENCODE_DB', path.join(dir, 'missing.db'));
  assert.equal(opencode.available(), false);
});

test('one folder per OpenCode project that has a top-level session', () => {
  addSession({ id: 'ses_a', project: 'p1' });
  addSession({ id: 'ses_b', project: 'p2' });
  addSession({ id: 'ses_child', project: 'p3', parent: 'ses_a' });
  assert.deepEqual(opencode.listFolders().sort(), ['opencode/p1', 'opencode/p2']);
});

test('a 1.x database without session_v2 lists nothing instead of failing', () => {
  const old = path.join(dir, 'old.db');
  const legacy = new DatabaseSync(old);
  legacy.exec('CREATE TABLE session (id text PRIMARY KEY)');
  legacy.close();
  setEnv('OPENCODE_DB', old);
  assert.deepEqual(opencode.listFolders(), []);
  assert.deepEqual(opencode.listSessionStamps('opencode/p1'), []);
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1'), null);
});

test('the file-based parts of the contract have nothing to do', () => {
  assert.deepEqual(opencode.listTranscripts('/anywhere'), []);
  assert.equal(opencode.sessionIdFromPath('/anywhere/x.jsonl'), null);
  assert.equal(opencode.transcriptPath({ sessionId: 'ses_a' }), null);
  assert.equal(opencode.deriveProjectPath(), null);
  assert.equal(opencode.folderForProject(), null);
});

// --- change detection ---

test('listSessionStamps skips subagents and archived sessions', () => {
  addSession({ id: 'ses_a', updated: T0 + 5 });
  addSession({ id: 'ses_child', parent: 'ses_a' });
  addSession({ id: 'ses_old', archived: T0 });
  addSession({ id: 'ses_other', project: 'p2' });
  assert.deepEqual(opencode.listSessionStamps('opencode/p1'), [{ sessionId: 'ses_a', locator: 'ses_a', stamp: new Date(T0 + 5).toISOString() }]);
});

test('the folder stamp moves when a session is written to or deleted', () => {
  addSession({ id: 'ses_a', updated: T0 });
  addSession({ id: 'ses_b', updated: T0 + 10 });
  const first = opencode.folderStamp('opencode/p1');
  assert.ok(first > 0);

  db.prepare('UPDATE session_v2 SET time_updated = ? WHERE id = ?').run(T0 + 20, 'ses_a');
  const second = opencode.folderStamp('opencode/p1');
  assert.notEqual(second, first);

  db.prepare('DELETE FROM session_v2 WHERE id = ?').run('ses_a');
  assert.notEqual(opencode.folderStamp('opencode/p1'), second);
});

test('a folder exists while its project has sessions', () => {
  addSession({ id: 'ses_a' });
  assert.equal(opencode.folderExists('opencode/p1'), true);
  assert.equal(opencode.folderExists('opencode/p9'), false);
  assert.equal(opencode.folderStamp('opencode/p9'), 0);
});

test("sessionStamp is the session row's update time, null once it is gone", () => {
  addSession({ id: 'ses_a', updated: T0 + 7 });
  assert.equal(opencode.sessionStamp({ sessionId: 'ses_a' }), new Date(T0 + 7).toISOString());
  assert.equal(opencode.sessionStamp({ sessionId: 'ses_missing' }), null);
});

test('a database replaced on disk is opened again', () => {
  addSession({ id: 'ses_a' });
  assert.deepEqual(opencode.listFolders(), ['opencode/p1']);
  db.close();
  fs.rmSync(dbFile);
  db = new DatabaseSync(dbFile);
  db.exec(SCHEMA);
  addSession({ id: 'ses_b', project: 'p2' });
  assert.deepEqual(opencode.listFolders(), ['opencode/p2']);
});

// --- session rows ---

test("readSessionFile turns a session into a row like the other CLIs'", () => {
  addSession({ id: 'ses_a', directory: '/work/app', title: 'Fix the login', created: T0, updated: T0 + 9000 });
  addMessage('ses_a', 'user', 4, user('Why does login fail?'));
  addMessage(
    'ses_a',
    'assistant',
    5,
    assistant([
      { type: 'reasoning', text: 'thinking about it' },
      { type: 'tool', id: 'call_1', name: 'shell', state: { status: 'completed', input: { command: 'ls' }, content: [{ type: 'text', text: 'a.js' }] } },
    ]),
  );
  addMessage('ses_a', 'assistant', 6, assistant([{ type: 'text', text: 'The token expired.' }]));
  addMessage('ses_a', 'idle', 7, { time: { created: T0 }, outcome: 'succeeded' });

  const row = opencode.readSessionFile('ses_a', 'opencode/p1', null);
  assert.equal(row.sessionId, 'ses_a');
  assert.equal(row.folder, 'opencode/p1');
  assert.equal(row.projectPath, '/work/app');
  assert.equal(row.runtime, 'opencode');
  assert.equal(row.sessionFile, null);
  assert.equal(row.summary, 'Why does login fail?');
  assert.equal(row.firstPrompt, 'Why does login fail?');
  assert.equal(row.aiTitle, 'Fix the login');
  assert.equal(row.customTitle, null);
  assert.equal(row.messageCount, 2);
  assert.equal(row.created, new Date(T0).toISOString());
  assert.equal(row.fileMtime, new Date(T0 + 9000).toISOString());
  assert.equal(row.modified, new Date(T0 + 6000).toISOString());
  assert.match(row.textContent, /Why does login fail\?/);
  assert.match(row.textContent, /The token expired\./);
  assert.doesNotMatch(row.textContent, /thinking about it/);
});

test("the summary is cut like the other CLIs'", () => {
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'user', 1, user('x'.repeat(300)));
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1').summary.length, 120);
});

test('the fallback "New session - <date>" title is not a title', () => {
  addSession({ id: 'ses_a', title: 'New session - 2026-11-21T09:06:53.228Z' });
  addMessage('ses_a', 'user', 1, user('hello'));
  assert.equal(opencode.readSessionFile('ses_a', 'opencode/p1').aiTitle, null);
});

test('a session nobody wrote to, a subagent and an archived session are not listed', () => {
  addSession({ id: 'ses_empty' });
  addSession({ id: 'ses_child', parent: 'ses_empty' });
  addMessage('ses_child', 'user', 1, user('do the subtask'));
  addSession({ id: 'ses_archived', archived: T0 });
  addMessage('ses_archived', 'user', 1, user('old'));
  assert.equal(opencode.readSessionFile('ses_empty', 'opencode/p1'), null);
  assert.equal(opencode.readSessionFile('ses_child', 'opencode/p1'), null);
  assert.equal(opencode.readSessionFile('ses_archived', 'opencode/p1'), null);
  assert.equal(opencode.readSessionFile('ses_missing', 'opencode/p1'), null);
});

// --- viewer ---

test('text and reasoning become Claude text and thinking blocks', () => {
  const entries = opencode.toViewerEntries([
    { type: 'user', seq: 1, time_created: T0, data: user('hi') },
    {
      type: 'assistant',
      seq: 2,
      time_created: T0 + 1,
      data: assistant([
        { type: 'reasoning', text: 'hmm' },
        { type: 'text', text: 'hello' },
      ]),
    },
  ]);
  assert.deepEqual(
    entries.map((e) => [e.type, e.message.content[0]]),
    [
      ['user', { type: 'text', text: 'hi' }],
      ['assistant', { type: 'thinking', thinking: 'hmm' }],
      ['assistant', { type: 'text', text: 'hello' }],
    ],
  );
  assert.equal(entries[0].timestamp, new Date(T0).toISOString());
});

test('a tool call becomes a tool_use and its output a tool_result with the same id', () => {
  const entries = opencode.toViewerEntries([
    {
      type: 'assistant',
      seq: 1,
      time_created: T0,
      data: assistant([
        {
          type: 'tool',
          id: 'call_1',
          name: 'shell',
          state: {
            status: 'completed',
            input: { command: 'ls', workdir: '/w' },
            content: [
              { type: 'text', text: 'a.js\n' },
              { type: 'text', text: 'b.js\n' },
            ],
          },
        },
      ]),
    },
  ]);
  assert.deepEqual(entries[0].message.content[0], { type: 'tool_use', id: 'call_1', name: 'Bash', input: { command: 'ls', workdir: '/w' } });
  assert.equal(entries[1].type, 'user');
  assert.deepEqual(entries[1].message.content[0], { type: 'tool_result', tool_use_id: 'call_1', content: 'a.js\nb.js\n', is_error: false });
});
