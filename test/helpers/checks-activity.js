// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the activity index, the pull requests and the agents that the checks read, in a database given.
const paths = require('../../testing/paths');

const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));

function activityDb(db) {
  // eslint-disable-next-line sonarjs/constructor-for-side-effects -- the store makes its tables when it is made
  new ActivityStore(db);
  db.exec('CREATE TABLE session_pull_requests (sessionId TEXT, url TEXT, linkedAt TEXT, isRemoved INTEGER)');
  db.exec('CREATE TABLE agent_profile_sessions (sessionId TEXT PRIMARY KEY, profileId TEXT, profileName TEXT, revision INTEGER, how TEXT, startedAt TEXT)');
  return db;
}

const addSession = (db, sessionId, folder) => db.prepare("INSERT INTO activity_sessions (sessionId, cli, projectPath, startedAt, endedAt) VALUES (?, 'claude', ?, 'a', 'b')").run(sessionId, folder);

const addWrite = (db, sessionId, target, { tool = 'Edit', at = '2026-01-01', state = 'ok' } = {}) => db.prepare("INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target, state) VALUES (1, ?, 'c', ?, ?, ?, ?)").run(sessionId, at, tool, target, state);

module.exports = { activityDb, addSession, addWrite };
