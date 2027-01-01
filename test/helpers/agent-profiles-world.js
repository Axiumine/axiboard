// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent profiles (src/main/agents/service.ts) on a database in memory, with a computer that is made up.
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { AgentProfiles } = require(paths.file('src/main/agents/service.ts'));
const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { SquadStore } = require(paths.file('src/main/agents/squads/store.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

/** A catalog of three agents and two skills. */
const CATALOG = path.join(__dirname, '..', 'fixtures', 'agent-catalog');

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

function profilesWorld({ usual = 'claude', enabled = ['claude', 'codex', 'opencode'], accounts = [], titles = {}, squads = [] } = {}) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const events = [];
  const open = [];
  const known = new Set(accounts);
  let ids = 0;
  let pauses = 0;
  const agents = new AgentProfiles({
    store: new AgentStore(database),
    catalog: new AgentCatalog(CATALOG),
    squads: new SquadStore(database, { defaults: squads }),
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
  // The trials are wired apart (app/agent-trials-wiring.ts): none is running.
  agents.trials ??= { overview: () => ({ busyWith: null }) };
  return { agents, database, events, open, accounts: known, paused: () => pauses };
}

module.exports = { profilesWorld, link, CATALOG };
