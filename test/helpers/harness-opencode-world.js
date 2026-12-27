// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What harness-opencode.test.js and harness-opencode-transcripts.test.js share.

const srcPaths = require('../../testing/paths');
const { beforeEach, afterEach } = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const opencode = require(srcPaths.file('harnesses/opencode'));

// The tables OpenCode 2.x keeps its conversations in, cut down to the columns
// the harness reads. Column names and types are the ones `opencode` 2.3.2
// creates (session_v2 / session_message / session_part).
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

let dir, dbFile, db;
const savedEnv = {};

function setEnv(key, value) {
  if (!(key in savedEnv)) savedEnv[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-fixture-'));
  dbFile = path.join(dir, 'opencode.db');
  db = new DatabaseSync(dbFile);
  db.exec(SCHEMA);
  setEnv('OPENCODE_DB', dbFile);
});

afterEach(() => {
  opencode.closeDb();
  try {
    db.close();
  } catch {
    // closed already
  }
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    delete savedEnv[key];
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

function addSession({ id, project = 'p1', directory = '/work/app', title = null, parent = null, archived = null, created = T0, updated = T0 }) {
  db.prepare(
    `INSERT INTO session_v2 (id, project_id, parent_id, slug, directory, title, version,
    time_created, time_updated, time_archived) VALUES (?, ?, ?, 'calm-otter', ?, ?, '2.3.2', ?, ?, ?)`,
  ).run(id, project, parent, directory, title, created, updated, archived);
}

let msgCounter = 0;

function addMessage(sessionId, type, seq, data) {
  const created = T0 + seq * 1000;
  const id = `msg_${String(++msgCounter).padStart(4, '0')}`;
  db.prepare(
    `INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data)
    VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, sessionId, type, seq, created, created, JSON.stringify(data));
  return id;
}

const user = (text) => ({ time: { created: T0 }, text, files: [] });

const assistant = (content, completed = true) => ({
  time: completed ? { created: T0, completed: T0 + 1 } : { created: T0 },
  agent: 'build',
  model: { id: 'm', providerID: 'p' },
  content,
});

/** What the test that runs now was given: each test file reads it in a beforeEach of its own, after the one above. */
const current = () => ({ dir, dbFile, db });

/** A new database where the old one was: the helpers write to it from now on. */
function newDatabase() {
  db = new DatabaseSync(dbFile);
  db.exec(SCHEMA);
  return db;
}

module.exports = { opencode, SCHEMA, T0, setEnv, addSession, addMessage, user, assistant, current, newDatabase };
