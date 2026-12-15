// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.ts (the Node Knowledge tab's service) wired to fakes: a database
// of projects, folders and settings in memory, a CBM client that answers what
// the test says and records its calls, and a locator. The module is a
// singleton: setup() starts it again from nothing.
'use strict';
const srcPaths = require('./paths');

const knowledge = require(srcPaths.file('knowledge'));

const quiet = { warn() {}, info() {}, error() {} };
const flush = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Projects, their folders and the settings, as db.ts keeps them. A folder is a
 * path, or { path, mode, sourcePath, branch } for a worktree. `deleteSetting`
 * is only there when `withDelete` says so (the module reads both shapes).
 */
function makeDb({ withDelete = false } = {}) {
  const rows = { projects: [], folders: [], settings: new Map() };
  const db = {
    rows,
    addProject: (id, folders, extra = {}) => {
      rows.projects.push({ id, name: id, ...extra });
      folders.forEach((folder, i) => {
        const spec = typeof folder === 'string' ? { path: folder } : folder;
        rows.folders.push({ projectId: id, mode: 'in-place', sortOrder: i, ...spec });
      });
    },
    getSetting: (key) => rows.settings.get(key) ?? null,
    setSetting: (key, value) => { rows.settings.set(key, JSON.parse(JSON.stringify(value))); },
    listProjects: () => rows.projects.slice(),
    getProject: (id) => rows.projects.find((p) => p.id === id) || null,
    listProjectFolders: (id) => rows.folders.filter((f) => f.projectId === id),
  };
  if (withDelete) db.deleteSetting = (key) => { rows.settings.delete(key); };
  return db;
}

function makeProjects(db) {
  return {
    requireAttachedFolder(projectId, folderPath) {
      if (!db.getProject(projectId)) throw new Error('Project not found');
      const folder = db.listProjectFolders(projectId).find((x) => x.path === folderPath);
      if (!folder) throw new Error('Repository is not attached to this project');
      return folder;
    },
  };
}

/** handlers[tool](args) answers a call; calls are recorded; a tool without a handler fails like CBM. */
function makeClient(handlers = {}) {
  const calls = [];
  const prompts = [];
  let found = { path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' };
  return {
    calls,
    prompts,
    handlers,
    setFound: (f) => { found = f; },
    resets: 0,
    async call(tool, args = {}, options) {
      calls.push({ tool, args, options });
      const handler = handlers[tool];
      if (!handler) throw Object.assign(new Error(`no handler for ${tool}`), { code: 'cbm-tool-error' });
      return handler(args);
    },
    async prompt(name, args) {
      prompts.push({ name, args });
      return `prompt ${name} for ${args.project}`;
    },
    refresh: () => found,
    reset() { this.resets += 1; },
    status: () => ({ running: true, binary: found, server: null, error: null, halted: false }),
  };
}

const registrations = { claude: null, codex: false, opencode: false };
const locator = {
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

/** Timers that run at once, on the next turn of the loop. */
const immediateTimers = { setTimeout: (fn) => { setImmediate(fn); return 1; }, clearTimeout() {} };

/**
 * Starts the module over fakes. `over` is merged into the context the module
 * is given (a key set to undefined is left out: the module's own default).
 */
function setup({ handlers = {}, projects: list = { p1: ['/work/api', '/work/web'] }, projectExtra = {}, withDelete = false, over = {} } = {}) {
  const db = makeDb({ withDelete });
  for (const [id, folders] of Object.entries(list)) db.addProject(id, folders, projectExtra[id]);
  const client = makeClient(handlers);
  const events = [];
  const ctx = {
    db,
    log: quiet,
    projects: makeProjects(db),
    client,
    locator,
    emit: (channel, payload) => events.push({ channel, ...payload }),
    timers: immediateTimers,
    runConfig: async () => '',
    fetchImpl: async () => ({ ok: true }),
    now: () => 1000,
    ...over,
  };
  for (const key of Object.keys(ctx)) if (ctx[key] === undefined) delete ctx[key];
  knowledge.init(ctx);
  return { db, client, events, ctx };
}

/** The graph on for a project, as a test starts from it. */
function graphOn(db, projectId, extra = {}) {
  db.setSetting(`knowledge:${projectId}`, { ...knowledge.settingsFor(projectId), enabled: true, ...extra });
}

/** CBM's list_projects table of graphs: [{ name, root_path }]. */
const listed = (...graphs) => () => ({ projects: graphs, has_more: false });

module.exports = { knowledge, quiet, flush, makeDb, makeClient, locator, registrations, immediateTimers, setup, graphOn, listed };
