// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sessions of an agent used since Monday, and its weekly limit (src/main/agents/agent-usage.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { weekStart, weeklyLimit, setWeeklyLimit, agentUsage, overWeeklyLimit } = require(paths.file('src/main/agents/agent-usage.ts'));
const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));

const NOW = new Date(2027, 0, 6, 12);

function database() {
  const db = memoryDatabase();
  createAgentTables(db);
  db.exec('CREATE TABLE activity_usage (sessionId TEXT, day TEXT, input INTEGER, output INTEGER, cacheRead INTEGER, cacheWrite INTEGER, costUsd REAL)');
  const link = (sessionId, profileId) => db.prepare("INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, startedAt) VALUES (?, ?, 'A', 1, 'started', 'now')").run(sessionId, profileId);
  const used = (sessionId, day, tokens, costUsd = null) => db.prepare('INSERT INTO activity_usage VALUES (?, ?, ?, ?, ?, ?, ?)').run(sessionId, day, tokens, 1, 1000, 2, costUsd);
  return { db, link, used };
}

test('a week begins on Monday by the calendar of the computer, on Sunday too', () => {
  assert.equal(weekStart(new Date(2027, 0, 4, 0, 0)), '2027-01-04');
  assert.equal(weekStart(new Date(2027, 0, 10, 23, 59)), '2027-01-04');
  assert.equal(weekStart(new Date(2027, 0, 2)), '2026-12-28');
});

test('the usage is that of the sessions of the agent since Monday, without cache reads', () => {
  const { db, link, used } = database();
  link('s1', 'a');
  link('s2', 'a');
  link('other', 'b');
  used('s1', '2027-01-03', 5000, 9);
  used('s1', '2027-01-04', 100, 0.5);
  used('s2', '2027-01-06', 200);
  used('other', '2027-01-06', 900, 1);
  assert.deepEqual(agentUsage(db, 'a', NOW), { tokens: 306, costUsd: 0.5, isPartial: true, sessions: 2, weeklyTokens: 0 });
  assert.deepEqual(agentUsage(db, 'nobody', NOW), { tokens: 0, costUsd: null, isPartial: false, sessions: 0, weeklyTokens: 0 });
});

test('a limit is a whole number of tokens; 0 takes it away; anything else changes nothing', () => {
  const { db } = database();
  assert.equal(setWeeklyLimit(db, 'a', 1000), true);
  for (const bad of [-1, 1.5, '5', Number.NaN, 1_000_000_000_001, null]) assert.equal(setWeeklyLimit(db, 'a', bad), false);
  assert.equal(weeklyLimit(db, 'a'), 1000);
  assert.equal(setWeeklyLimit(db, 'a', 0), true);
  assert.equal(weeklyLimit(db, 'a'), 0);
});

test('an agent is over when it reaches its limit, and never without one', () => {
  const { db, link, used } = database();
  link('s1', 'a');
  used('s1', '2027-01-05', 1497);
  const agent = { id: 'a', name: 'Reviewer' };
  assert.equal(overWeeklyLimit(db, agent, NOW), null);
  setWeeklyLimit(db, 'a', 1501);
  assert.equal(overWeeklyLimit(db, agent, NOW), null);
  setWeeklyLimit(db, 'a', 1500);
  assert.equal(overWeeklyLimit(db, agent, NOW), 'Reviewer has used 1,500 tokens this week, over its limit of 1,500 (its Settings, Weekly limit).');
  assert.equal(overWeeklyLimit(db, agent, new Date(2027, 0, 11, 9)), null, 'a new week');
});
