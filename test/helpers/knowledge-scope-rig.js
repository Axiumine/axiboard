// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders, the fake CBM and the module that test/knowledge-scope*.test.js set up.
const srcPaths = require('../../testing/paths');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const knowledge = require(srcPaths.file('knowledge'));

const quiet = { warn() {}, info() {}, error() {} };

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file)) || 'git';
function tmp() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kn-scope-')));
}

function fakeDb() {
  const rows = { projects: [], folders: [], settings: new Map() };
  return {
    rows,
    addProject: (id, { root = null, folders = [] } = {}) => {
      rows.projects.push({ id, name: id, root });
      folders.forEach((f, i) => {
        const spec = typeof f === 'string' ? { path: f } : f;
        rows.folders.push({ projectId: id, mode: 'in-place', sortOrder: i, ...spec });
      });
    },
    getSetting: (key) => rows.settings.get(key) ?? null,
    setSetting: (key, value) => {
      rows.settings.set(key, JSON.parse(JSON.stringify(value)));
    },
    deleteSetting: (key) => {
      rows.settings.delete(key);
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

/**
 * A CBM that keeps its graphs: index_repository (async) makes or refreshes one
 * (a name, or the one CBM makes from the path), status says it succeeded.
 */
function cbmWorld({ graphs = [], coverage = () => ({ scopes: [] }), failLink = () => false } = {}) {
  const world = { graphs: graphs.map((g) => ({ ...g })), calls: [] };
  const derived = (p) => p.replace(/^\/+/, '').replace(/[^A-Za-z0-9._-]+/g, '-');
  const handlers = {
    list_projects: () => ({ projects: world.graphs.map((g) => ({ name: g.name, root_path: g.root_path })), has_more: false }),
    index_repository: (args) => {
      if (args.status) return { state: 'succeeded' };
      if (args.mode === 'cross-repo-intelligence') {
        if (failLink(args)) throw new Error(`cannot link ${args.name}`);
        return { status: 'ran' };
      }
      const name = args.name || derived(args.repo_path);
      if (!world.graphs.some((g) => g.name === name)) world.graphs.push({ name, root_path: args.repo_path });
      return { state: 'queued' };
    },
    delete_project: (args) => {
      world.graphs = world.graphs.filter((g) => g.name !== args.project);
      return { deleted: true };
    },
    index_status: (args) => ({ project: args.project, status: 'ready', nodes: 10, edges: 5, indexed_at: '2026-11-25T10:00:00Z' }),
    check_index_coverage: (args) => coverage(args),
  };
  const client = {
    calls: world.calls,
    async call(tool, args = {}) {
      world.calls.push({ tool, args });
      const h = handlers[tool];
      if (!h) throw Object.assign(new Error(`no handler for ${tool}`), { code: 'cbm-tool-error' });
      return h(args);
    },
    async prompt() {
      return '';
    },
    refresh: () => ({ path: '/opt/cbm/codebase-memory-mcp', version: '0.12.1', ok: true, source: 'installed' }),
    reset() {},
    status: () => ({ running: true, error: null, halted: false }),
  };
  return { world, client, derived };
}

const fakeLocator = {
  SERVER_NAME: 'codebase-memory-mcp',
  registeredServer: () => null,
  codexRegistered: () => false,
  opencodeRegistered: () => false,
  MIN_VERSION: [0, 12, 1],
  CBM_VERSION: '0.12.1',
  RELEASE_PAGE: 'https://example.invalid/releases',
  latestCbm: async () => null,
  assetFor: () => null,
  isNewerVersion: () => false,
  defaultInstallDir: () => '/home/u/.local/bin',
};

function setup({ db, client, runGit, cbmDir = null, syncBrief } = {}) {
  const events = [];
  knowledge.init({
    db,
    log: quiet,
    projects: fakeProjects(db),
    client,
    locator: fakeLocator,
    emit: (channel, payload) => events.push({ channel, ...payload }),
    timers: {
      setTimeout: (fn) => {
        setImmediate(fn);
        return 1;
      },
      clearTimeout() {},
    },
    runConfig: async () => '',
    fetchImpl: async () => ({ ok: true }),
    now: () => 1000,
    runGit: runGit || (async () => null),
    cbmDir,
    syncBrief: syncBrief || (async () => {}),
  });
  return { events };
}

function settingsWith(db, projectId, patch) {
  db.setSetting(`knowledge:${projectId}`, { ...knowledge.settingsFor(projectId), ...patch });
}

function git(cwd, ...args) {
  return execFileSync(GIT, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', '-c', 'protocol.file.allow=always', ...args], { cwd, stdio: 'pipe' }).toString();
}

function repo(dir, files = { 'a.js': 'module.exports = 1;\n' }) {
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  git(dir, 'init', '-q');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'init');
  return dir;
}

module.exports = { quiet, tmp, fakeDb, fakeProjects, cbmWorld, fakeLocator, setup, settingsWith, git, repo };
