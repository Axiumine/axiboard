// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents' tables on a database in memory, with a clock and ids a test can read.
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const profile = (id, more = {}) => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  role: '',
  instructions: 'one',
  revision: 1,
  cli: 'claude',
  model: '',
  effort: '',
  claudeConfigDir: '',
  permissions: {},
  toolGroups: null,
  callable: true,
  proposes: true,
  icon: 'sparkle',
  color: 'indigo',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  catalogId: null,
  firstUsedAt: null,
  createdAt: id,
  updatedAt: 'now',
  ...more,
});

function agentWorld() {
  const db = memoryDatabase();
  createScheduleTables(db);
  const store = new AgentStore(db);
  let ids = 0;
  let second = 0;
  const now = () => `2026-01-01T00:00:${String(second++).padStart(2, '0')}.000Z`;
  const newId = () => `id-${++ids}`;
  const addAgent = (id, more) => store.insert(profile(id, more), 'user');
  const link = (sessionId, profileId, projectId = 'shop') => store.links.linkSession({ sessionId, profileId, profileName: profileId, revision: 1, how: 'started', fromSessionId: null, projectId, choices: { cli: 'claude', model: '', effort: '', permissions: {} }, toolLimit: null, startedAt: sessionId });
  return { db, store, now, newId, addAgent, link };
}

module.exports = { agentWorld, profile };
