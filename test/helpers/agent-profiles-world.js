// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles (src/main/agents/service.ts) on a database in memory, with a computer that is made up.
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { AgentProfiles } = require(paths.file('src/main/agents/service.ts'));
const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

/** The link of a session to the agent `profileId`; its start is its id, so the order of a page is known. */
const link = (sessionId, profileId, more = {}) => ({
  sessionId,
  profileId,
  profileName: 'Agent',
  revision: 1,
  how: 'started',
  fromSessionId: null,
  projectId: 'p1',
  choices: { cli: 'claude', model: 'opus', effort: '', permissions: {} },
  toolLimit: null,
  startedAt: sessionId,
  ...more,
});

function profilesWorld({ usual = 'claude', enabled = ['claude', 'codex', 'opencode'], accounts = [], titles = {} } = {}) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const events = [];
  const open = [];
  const known = new Set(accounts);
  let ids = 0;
  let pauses = 0;
  const agents = new AgentProfiles({
    store: new AgentStore(database),
    defaultCli: () => usual,
    isCliEnabled: (cli) => enabled.includes(cli),
    isClaudeAccount: (id) => known.has(id),
    openSessions: () => open,
    titleOf: (sessionId) => titles[sessionId] ?? '',
    projectExists: (id) => id === 'p1',
    projectOfTrack: (id) => (id === 't1' ? 'p1' : null),
    emit: (...args) => events.push(args),
    schedulesChanged: () => {
      pauses += 1;
    },
    now: () => '2026-01-01T00:00:00.000Z',
    newId: () => `agent-${++ids}`,
  });
  return { agents, database, events, open, accounts: known, paused: () => pauses };
}

module.exports = { profilesWorld, link };
