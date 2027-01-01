// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launches of agents (src/main/agents/agent-launch.ts) over the real store and links on Node's own SQLite, and the
// real context files in a temporary folder.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { createAgentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { createAgentContextFiles } = require(paths.file('src/main/agents/agent-files.ts'));
const { newProfile } = require(paths.file('src/main/agents/new-profile.ts'));
const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const NOW = '2026-05-04T10:00:00.000Z';

/** A store with no agent in it, on a database of its own. */
function agentStore() {
  const database = memoryDatabase();
  createScheduleTables(database);
  const store = new AgentStore(database);
  const add = (id, over = {}) => {
    const clis = { defaultCli: () => 'claude', isCliEnabled: () => true };
    const profile = { ...newProfile({ name: `Agent ${id}` }, null, clis, { id, now: NOW, others: store.list(), squadIds: [] }), ...over };
    store.insert(profile, 'user');
    return profile;
  };
  return { database, store, add };
}

function launchRig({ knowledge, scheduled = {}, launchers = {}, refusal, meta = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-agent-launch-'));
  const { store, add, database } = agentStore();
  const seen = { changed: [], status: [], warn: [], error: [] };
  const launches = createAgentLaunches();
  const deps = {
    profile: (id) => store.get(id),
    profiles: () => store.list(),
    links: store.links,
    knowledge: () => knowledge,
    files: createAgentContextFiles(() => path.join(dir, 'context')),
    scheduleOf: (id) => scheduled[id] ?? null,
    launchedBy: (id) => launchers[id] ?? null,
    changed: (id) => seen.changed.push(id),
    status: (text) => seen.status.push(text),
    log: { warn: (...args) => seen.warn.push(args.join(' ')), error: (...args) => seen.error.push(args.map(String).join(' ')) },
    now: () => NOW,
  };
  launches.connect(deps);
  if (refusal) launches.checkWith(refusal);

  const request = ({ sessionId = 's1', isNew = true, event = null } = {}) => ({ sessionId, isNew, event, projectPath: dir, deps: { DEFAULT_HARNESS: 'claude', getMeta: (id) => meta[id] ?? null } });
  /** The launch of a session with these options; `how` says whether it is new, resumed, asked by a window. */
  const start = (sessionOptions, how = {}) => {
    const isNew = how.isNew ?? true;
    return launches.withAgent(request(how), { isPlainTerminal: false, cachedSession: how.cachedSession ?? null, startFresh: how.startFresh ?? isNew, sessionOptions, projectEnv: {} });
  };
  /** Starts a session of `agent` and records it, as a launch does once the process runs. */
  const run = (sessionId, sessionOptions, how = {}) => {
    const result = start(sessionOptions, { ...how, sessionId });
    launches.started(sessionId, result.agentLink);
    return result;
  };
  return { launches, deps, store, add, database, dir, seen, request, start, run, close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

module.exports = { launchRig, agentStore, NOW };
