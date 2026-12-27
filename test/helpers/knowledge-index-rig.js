// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake database, projects and CBM client that test/knowledge*.test.js give knowledge.ts.
const srcPaths = require('../../testing/paths');

const knowledge = require(srcPaths.file('knowledge'));

const quiet = { warn() {}, info() {}, error() {} };
const flush = () => new Promise((r) => setImmediate(r));

function fakeDb() {
  const rows = { projects: [], folders: [], settings: new Map() };
  return {
    rows,
    addProject: (id, folders) => {
      rows.projects.push({ id, name: id });
      folders.forEach((p, i) => rows.folders.push({ projectId: id, path: p, mode: 'in-place', sortOrder: i }));
    },
    getSetting: (key) => rows.settings.get(key) ?? null,
    setSetting: (key, value) => {
      rows.settings.set(key, JSON.parse(JSON.stringify(value)));
    },
    listProjects: () => rows.projects.slice(),
    getProject: (id) => rows.projects.find((p) => p.id === id) || null,
    listProjectFolders: (id) => rows.folders.filter((f) => f.projectId === id),
  };
}

function fakeProjects(db) {
  return {
    requireAttachedFolder(projectId, folderPath) {
      if (!db.getProject(projectId)) throw new Error('Project not found');
      const f = db.listProjectFolders(projectId).find((x) => x.path === folderPath);
      if (!f) throw new Error('Repository is not attached to this project');
      return f;
    },
  };
}

/** handlers[tool](args) → result; calls are recorded. */
function fakeClient(handlers = {}) {
  const calls = [];
  const prompts = [];
  let found = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };
  return {
    calls,
    prompts,
    setFound: (f) => {
      found = f;
    },
    resets: 0,
    async call(tool, args = {}) {
      calls.push({ tool, args });
      const h = handlers[tool];
      if (!h) throw Object.assign(new Error(`no handler for ${tool}`), { code: 'cbm-tool-error' });
      return h(args);
    },
    async prompt(name, args) {
      prompts.push({ name, args });
      return `prompt ${name} for ${args.project}`;
    },
    refresh: () => found,
    reset() {
      this.resets += 1;
    },
    status: () => ({ running: true, binary: found, server: null, error: null, halted: false }),
  };
}

const registrations = { claude: null, codex: false, opencode: false };

const fakeLocator = {
  SERVER_NAME: 'codebase-memory-mcp',
  registeredServer: () => registrations.claude,
  codexRegistered: () => registrations.codex,
  opencodeRegistered: () => registrations.opencode,
  MIN_VERSION: [0, 12, 1],
  CBM_VERSION: '0.12.1',
  RELEASE_PAGE: 'https://example.invalid/releases',
  latestCbm: async () => '0.12.3',
  assetFor: () => ({ name: 'cbm.tar.gz', exe: 'codebase-memory-mcp' }),
  isNewerVersion: (a, b) => a !== b && a > b,
  defaultInstallDir: () => '/home/u/.local/bin',
  downloadCbm: async () => ({ path: '/home/u/.local/bin/codebase-memory-mcp', version: '0.12.1' }),
};

function setup({ handlers = {}, projects: list = { p1: ['/work/api', '/work/web'] }, timers, runConfig, fetchImpl } = {}) {
  const db = fakeDb();
  for (const [id, folders] of Object.entries(list)) db.addProject(id, folders);
  const client = fakeClient(handlers);
  const events = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client,
    locator: fakeLocator,
    emit: (channel, payload) => events.push({ channel, ...payload }),
    timers: timers || {
      setTimeout: (fn) => {
        setImmediate(fn);
        return 1;
      },
      clearTimeout() {},
    },
    runConfig: runConfig || (async () => ''),
    fetchImpl: fetchImpl || (async () => ({ ok: true })),
    now: () => 1000,
  });
  return { db, client, events };
}

// The graph on, as a test starts from it (setSettings would also read the folders that have none).
function graphOn(db, projectId) {
  db.setSetting(`knowledge:${projectId}`, { ...knowledge.settingsFor(projectId), enabled: true });
}

module.exports = { quiet, flush, fakeDb, fakeProjects, fakeClient, registrations, fakeLocator, setup, graphOn };
