// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A `!` command the user runs in OpenCode reaches the viewer once it has ended, with its output.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const opencode = require(srcPaths.file('harnesses/opencode'));

/** A database of OpenCode 2.x with one session, cut down to what the reads need, and its messages added in turn. */
function session(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-shell-'));
  const file = path.join(dir, 'opencode.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE session_v2 (id text PRIMARY KEY);
    CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text);
    CREATE TABLE session_part (message_id text, session_id text, ordinal integer, data text, time_updated integer)`);
  const before = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = file;
  t.after(() => {
    opencode.closeDb();
    db.close();
    if (before === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = before;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    add: (seq, type, data) => db.prepare("INSERT INTO session_message VALUES (?, 's', ?, ?, 0, 0, ?)").run(`m${seq}`, type, seq, JSON.stringify(data)),
    set: (seq, data) => db.prepare('UPDATE session_message SET data = ? WHERE id = ?').run(JSON.stringify(data), `m${seq}`),
    read: (cursor) => opencode.readEntriesSince({ sessionId: 's' }, cursor),
  };
}

test('a command still running is left for the next read', (t) => {
  const s = session(t);
  s.add(1, 'user', { text: 'go' });
  s.add(2, 'shell', { command: 'sleep 9', status: 'running' });
  const first = s.read(0);
  assert.deepEqual([first.entries.length, first.cursor], [1, 1]);
  s.set(2, { command: 'sleep 9', status: 'completed', exit: 0, output: 'done' });
  const next = s.read(first.cursor);
  assert.deepEqual(
    next.entries.map((e) => e.message.content[0].type),
    ['tool_use', 'tool_result'],
  );
  assert.equal(next.cursor, 2);
});

test('a command left running by a shutdown is not waited for once the conversation moved on', (t) => {
  const s = session(t);
  s.add(1, 'shell', { command: 'sleep 9' });
  s.add(2, 'user', { text: 'again' });
  const read = s.read(0);
  assert.deepEqual([read.entries.length, read.cursor], [2, 2]);
});
