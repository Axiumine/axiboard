// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/unattended-wiring.ts put together over a database in memory, a folder of its own and stand-ins for what asks the
// outside world: the usage of the CLIs, GitHub, the worktrees and the sessions.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fakeIpc } = require('../../testing/fake-ipc');
const { memoryDatabase } = require('../../testing/memory-sqlite');
const paths = require('../../testing/paths');

/** What the stand-ins answer; each test sets what it needs. */
const outside = {};

function standIn(file, more) {
  const id = paths.file(file);
  const real = require(id);
  require.cache[id].exports = { ...real, ...more };
}

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-unattended-')));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.CODEX_HOME = path.join(home, 'codex');
process.env.XDG_DATA_HOME = path.join(home, 'data');
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

standIn('src/main/codex-auth.ts', { getAuthMode: () => outside.codexMode });
standIn('src/main/usage-cache.ts', {
  claudeUsage: {
    raw: async (configDir) => {
      outside.accountsRead.push(configDir);
      return outside.claudeUsage;
    },
  },
  codexUsage: { raw: async () => outside.codexUsage },
});
standIn('src/main/pull-request-detail.ts', {
  checks: async (folder, at) => ({ checks: [{ bucket: 'fail', name: `unit ${at.number}` }], folder }),
  conversation: async () => ({ timeline: { items: [{ author: 'ana', body: 'token ghp_abcdefghijklmnopqrstuvwxyz0123456789' }] } }),
});
standIn('src/main/worktrees.ts', {
  removeWorktree: async (...args) => {
    outside.removed.push(args);
    if (outside.removal instanceof Error) throw outside.removal;
    return outside.removal;
  },
});

const { wireUnattended } = require(paths.file('src/main/app/unattended-wiring.ts'));
const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));
const { quotaReserve } = require(paths.file('src/main/agents/quota-reserve.ts'));
const { waitTools } = require(paths.file('src/main/agents/wait-tools.ts'));
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { TICK_MS } = require(paths.file('src/main/agents/wait-until.ts'));
const { FactoryStore } = require(paths.file('src/main/factory/store.ts'));

/** 10:00 of a Monday, by the computer's calendar. */
const NOW = new Date(2027, 0, 4, 10).getTime();

function reset() {
  Object.assign(outside, {
    codexMode: 'chatgpt',
    codexUsage: {},
    claudeUsage: { five_hour: { utilization: 10, resets_at: new Date(NOW + 3_600_000).toISOString() }, seven_day: { utilization: 5 } },
    accountsRead: [],
    removed: [],
    removal: {},
  });
}

let folders = 0;
function folder(...inside) {
  folders += 1;
  const dir = path.join(home, `f${folders}`);
  fs.mkdirSync(dir);
  for (const one of inside) fs.mkdirSync(path.join(dir, one), { recursive: true });
  return dir;
}

function database() {
  const db = memoryDatabase();
  createScheduleTables(db);
  createAgentTables(db);
  db.exec('CREATE TABLE activity_usage (sessionId TEXT, day TEXT, input INTEGER, output INTEGER, cacheWrite INTEGER, costUsd REAL)');
  return db;
}

function hostOf(h, ipc) {
  const listed = () => h.projects;
  return {
    ipcMain: ipc.ipcMain,
    dbModule: {
      database: h.db,
      getMeta: (id) => h.meta[id],
      getSetting: (key) => h.settings.get(key),
      setSetting: (key, value) => h.settings.set(key, value),
      listSchedules: () => h.schedules,
      listProjects: listed,
      listProjectFolders: (id) => h.folders.filter((one) => one.projectId === id),
      setSessionLaunch: (id, launch) => (h.meta[id] = { ...h.meta[id], ...launch }),
    },
    log: { info() {}, warn() {}, error: (...args) => h.errors.push(args) },
    addSink: (sink) => h.sinks.push(sink),
    emit: (channel) => h.emitted.push(channel),
    state: { sessionsReady: Promise.resolve() },
    activeSessions: h.active,
    getCachedSession: (id) => h.cached[id],
    userNotifications: { send: (sessionId, notice) => h.notices.push([sessionId, notice]) },
    claudeAccounts: { has: (id) => id.startsWith('acc'), configDir: (id) => path.join(home, id), configFile: (id) => path.join(home, `${id || 'own'}.json`), settingsFile: (id) => path.join(home, `${id || 'own'}-settings.json`) },
    projects: {
      planTools: () => ({ read: () => h.plan }),
      claudeAccountOf: (id) => h.accounts[id] ?? null,
      envFilesFor: async () => {
        if (h.envFiles instanceof Error) throw h.envFiles;
        return h.envFiles;
      },
    },
    createProjectWorktree: async (projectId, spec) => {
      h.worktrees.push([projectId, spec]);
      return h.worktree(spec);
    },
  };
}

function wiringOf(h) {
  return {
    app: { getPath: () => h.userData, on: (event, run) => (h.quit = run) },
    agents: { store: { get: (id) => h.profiles[id] ?? null, links: { linkOf: (id) => h.links[id] ?? null } } },
    sessionTools: {
      awaitings: { serveRows: (rows) => (h.awaited = rows) },
      delivery: { enqueue: (...args) => h.typed.push(args) },
      squads: { post: (message) => ({ number: h.posted.push(message) }) },
      control: { shared: { live: { currentId: (id) => h.ids[id] ?? id } } },
    },
    launcher: {
      launch: async (spec, trusted) => {
        h.launched.push([spec, trusted]);
        return h.launch(spec);
      },
      defaultOptions: (root) => h.defaults(root),
    },
  };
}

/** The app as main.ts hands it over, wired. `t` mocks the clock and takes the wiring down at the end. */
function world(t) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: NOW });
  reset();
  const h = {
    db: database(),
    settings: new Map(),
    meta: {},
    cached: {},
    active: new Map(),
    projects: [],
    folders: [],
    schedules: [],
    plan: { ok: true, phases: [], todos: [] },
    profiles: {},
    links: {},
    ids: {},
    accounts: {},
    envFiles: [],
    userData: folder(),
    errors: [],
    emitted: [],
    notices: [],
    typed: [],
    posted: [],
    launched: [],
    worktrees: [],
    sinks: [],
    launch: () => ({ sessionId: 'new-session' }),
    /** The settings of a folder, as the launcher reads them. */
    defaults: () => ({ permissionMode: 'default' }),
    worktree: (spec) => ({ worktree: { path: path.join(spec.repoPath, 'wt'), branch: spec.branch, mainPath: spec.repoPath } }),
  };
  agentLaunches.checkWith(async () => h.refusal ?? null);
  const ipc = fakeIpc();
  wireUnattended(hostOf(h, ipc), wiringOf(h));
  h.invoke = ipc.invoke;
  h.say = (channel, ...args) => h.sinks.forEach((sink) => sink(channel, args));
  /** A look is not awaited by the timer: waits for what it should do, or lets what is under way go by. */
  h.settle = async (done) => {
    if (!done) {
      for (let i = 0; i < 100; i += 1) await new Promise((resolve) => setImmediate(resolve));
      return;
    }
    for (const end = performance.now() + 60_000; !done();) {
      if (performance.now() > end) throw new Error('it did not happen');
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
  h.tick = async (done) => {
    t.mock.timers.tick(TICK_MS);
    await h.settle(done);
  };
  t.after(() => h.quit());
  return h;
}

module.exports = { world, outside, folder, home, NOW, quotaReserve, waitTools, FactoryStore, TICK_MS };
