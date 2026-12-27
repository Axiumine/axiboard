// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the OpenCode harness gives the activity index (src/main/harnesses/opencode.ts): the messages of a
// session as they are stored, and the subagents a session started. The database is built as
// test/harness-opencode.test.js builds it, cut down to the columns the harness reads.
const srcPaths = require('../testing/paths');
const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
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
    time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL
  );
  CREATE TABLE session_part (
    message_id text NOT NULL, session_id text NOT NULL, ordinal integer NOT NULL, type text NOT NULL,
    call_id text, time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL,
    PRIMARY KEY (message_id, ordinal)
  );
`;

const T0 = Date.parse('2026-11-21T10:00:00.000Z');

let dir;
let db;
let saved;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-activity-'));
  db = new DatabaseSync(path.join(dir, 'opencode.db'));
  db.exec(SCHEMA);
  saved = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = path.join(dir, 'opencode.db');
});
afterEach(() => {
  opencode.closeDb();
  db.close();
  if (saved === undefined) delete process.env.OPENCODE_DB;
  else process.env.OPENCODE_DB = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

function addSession({ id, parent = null, created = T0 }) {
  db.prepare(
    `INSERT INTO session_v2 (id, project_id, parent_id, slug, directory, title, version, time_created, time_updated)
    VALUES (?, 'p1', ?, 'calm-otter', '/work/app', null, '2.3.2', ?, ?)`,
  ).run(id, parent, created, created);
}

let counter = 0;
function addMessage(sessionId, type, seq, data) {
  db.prepare('INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, ?, ?, ?, ?, ?)').run(`msg_${++counter}`, sessionId, type, seq, T0 + seq, T0 + seq, JSON.stringify(data));
}

const user = (text) => ({ time: { created: T0 }, text, files: [] });
const assistant = (content, completed = true) => ({
  time: completed ? { created: T0, completed: T0 + 1 } : { created: T0 },
  agent: 'build',
  model: { id: 'm', providerID: 'p' },
  content,
});

test('readMessagesSince gives the messages themselves, which the activity index reads', () => {
  addSession({ id: 'ses_a' });
  addMessage('ses_a', 'user', 1, user('go'));
  addMessage('ses_a', 'assistant', 2, assistant([{ type: 'text', text: 'done' }]));
  addMessage('ses_a', 'assistant', 3, assistant([{ type: 'text', text: 'partial' }], false));
  const first = opencode.readMessagesSince('ses_a', 0);
  assert.deepEqual(
    first.messages.map(({ type, seq }) => [type, seq]),
    [
      ['user', 1],
      ['assistant', 2],
    ],
  );
  assert.deepEqual([first.cursor, first.reset], [2, false]);
  assert.equal(first.messages[1].data.content[0].text, 'done');
  assert.deepEqual(opencode.readMessagesSince('ses_a', 2).messages, []);
  const again = opencode.readMessagesSince('ses_a', 99);
  assert.deepEqual([again.reset, again.messages.length, again.cursor], [true, 2, 2]);
  assert.deepEqual(opencode.readMessagesSince('nobody', -5), { messages: [], cursor: 0, reset: false });
});

test('childSessionIds are the subagents a session started, in the order they were', () => {
  addSession({ id: 'ses_a', created: T0 });
  addSession({ id: 'ses_c2', parent: 'ses_a', created: T0 + 20 });
  addSession({ id: 'ses_c1', parent: 'ses_a', created: T0 + 10 });
  addSession({ id: 'ses_other', parent: 'ses_b', created: T0 });
  assert.deepEqual(opencode.childSessionIds('ses_a'), ['ses_c1', 'ses_c2']);
  assert.deepEqual(opencode.childSessionIds('ses_c1'), []);
});
