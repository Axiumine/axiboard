// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The agent profiles of the tests of the agents' tools: the real store and service, put together as the app does
// (app/agents-wiring.ts), on a database in memory. No CLI is run and nothing of the computer is read.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');
const { addSession, createManageApp, createWorld } = require('../../testing/manage-app');
const { CATALOG } = require('./agent-profiles-world');

// A closed question runs no CLI here: what it was given is kept, with the text of its system prompt in `told` (it is in
// a file while the CLI runs), and `cli.answer` is what comes back.
const cli = { runs: [], told: [], answer: 'An answer.' };
const shellRun = require(paths.file('src/main/shell-run.ts'));
require.cache[paths.file('src/main/shell-run.ts')].exports = {
  ...shellRun,
  runThroughShell: async (spec) => {
    cli.runs.push(spec);
    const file = spec.args[spec.args.indexOf('--system-prompt-file') + 1];
    cli.told.push(spec.args.includes('--system-prompt-file') ? fs.readFileSync(file, 'utf8') : '');
    return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: cli.answer }), stderr: '', timedOut: false, cancelled: false };
  },
};

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { createSessionAgents, withAgents } = require(paths.file('src/main/app/agent-tools-wiring.ts'));
const { createAgents } = require(paths.file('src/main/app/agents-wiring.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const dirs = [];
process.on('exit', () => {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** `agents` is the service, `database` its tables, `dir` a folder of its own, and `add` makes one the user made. */
function createAgentWorld(catalog = new AgentCatalog(CATALOG), squads = []) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-agent-tools-'));
  dirs.push(dir);
  const agents = createAgents({
    ipcMain: { handle() {} },
    db: {
      database,
      getSetting: () => ({}),
      getMeta: () => null,
      getCachedSessionInfo: () => null,
      getProject: (id) => ({ id, root: dir }),
      getTrack: () => null,
      listProjectFolders: () => [],
      listProjects: () => [],
    },
    userDataDir: dir,
    notifications: { send() {} },
    log: { warn() {}, error() {} },
    activeSessions: new Map(),
    emit() {},
    addSink() {},
    isCliEnabled: () => true,
    isClaudeAccount: (id) => id === 'default',
    schedulesChanged() {},
    catalog,
    squads,
  });
  const add = (input) => agents.create(input);
  /** A session of the agent `profile`, as a launch links it. */
  const link = (sessionId, profile, more = {}) =>
    agents.store.links.linkSession({
      sessionId,
      profileId: profile.id,
      profileName: profile.name,
      revision: profile.revision,
      how: 'user',
      fromSessionId: null,
      projectId: 'app',
      choices: null,
      toolLimit: null,
      startedAt: '2026-01-02T03:04:05.000Z',
      ...more,
    });
  return { agents, database, dir, add, link, settings: new Map(), events: [], cli };
}

/**
 * The control core of testing/manage-app.js with the agents over it, as app/session-control-wiring.ts puts them. The
 * CLI of a closed question is `world.cli`, and no program is run.
 */
function createAgentApp({ settings, refusal = null, given = {}, squads = [] } = {}) {
  const made = createAgentWorld(undefined, squads);
  const world = createWorld(settings);
  const launches = [];
  const checked = [];
  const launch = async (spec, extra) => {
    launches.push({ spec, extra });
    const sessionId = `new-${launches.length}`;
    addSession(world, sessionId, { ...extra.launch, live: spec.mode === 'resume' ? {} : { runtime: spec.runtime } });
    return { sessionId };
  };
  const db = {
    database: made.database,
    getMeta: (id) => world.rows.get(id) ?? null,
    getCachedSessionInfo: (id) => world.cached.get(id) ?? null,
    getSetting: (key) => made.settings.get(key),
    setSetting: (key, value) => made.settings.set(key, value),
  };
  const preflight = {
    refusal: async (asked) => {
      checked.push(asked);
      return refusal;
    },
  };
  const projectOf = (id) => world.rows.get(id)?.projectId ?? null;
  const agentsOf = createSessionAgents({ agents: made.agents, db, preflight, projectOf });
  const app = createManageApp(world, { launcher: { launch }, agents: agentsOf, ...given });
  // Put over by a test that keeps tasks.
  app.host.app.holdAgentTask ??= () => {};
  const core = Object.assign(Object.create(app.control), { toolsFor: async () => [], instructionsFor: async () => 'Base' });
  const control = withAgents(core, {
    agents: made.agents,
    db,
    projectOf,
    runtimeOf: (id) => world.live.get(id)?.runtime,
    cliTitleOf: (id) => world.live.get(id)?._cliTitle,
    consult: { contextOf: async () => ({ launch: {}, env: {} }), newOpencodeId: () => 'ses', hideSession() {}, tmpDir: made.dir },
    confirmations: () => app.host.app.confirmations(),
    isCliEnabled: () => true,
    emit: (...args) => made.events.push(args),
    log: { error: (...args) => world.errors.push(args) },
  });
  const use = async (name, args, caller = 'lead') => {
    const result = await control.call(caller, name, args);
    if (!result.ok) throw new Error(`${name}: ${result.error}`);
    return result.value;
  };
  const no = async (name, args, caller = 'lead') => {
    const result = await control.call(caller, name, args);
    if (result.ok) throw new Error(`${name} was not refused: ${JSON.stringify(result.value)}`);
    return result.error;
  };
  return { ...made, app, world, control, sessionAgents: agentsOf, launches, checked, use, no, db };
}

module.exports = { createAgentApp, createAgentWorld };
