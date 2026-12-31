// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the agents' knowledge share: the tables on Node's own SQLite, a clock and ids that go up, a memory
// book over made-up repositories, and folders of their own on the disk.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { AgentStore } = require(paths.file('src/main/agents/store.ts'));
const { AgentMemoryBook } = require(paths.file('src/main/agents/agent-memory.ts'));
const { AgentKnowledgeHub } = require(paths.file('src/main/agents/knowledge.ts'));
const { ActivityStore } = require(paths.file('src/main/activity/store.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const profile = (id, more = {}) => ({
  id,
  slug: id,
  name: id.toUpperCase(),
  role: '',
  instructions: '',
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
  updatedAt: id,
  ...more,
});

/** A time that goes up by a second at every call, and ids that count. */
function counters() {
  let ticks = 0;
  let ids = 0;
  return {
    now: () => {
      ticks += 1;
      return new Date(Date.UTC(2026, 0, 1, 0, 0, ticks)).toISOString();
    },
    newId: () => {
      ids += 1;
      return `id${ids}`;
    },
  };
}

function agentDatabase() {
  const db = memoryDatabase();
  createScheduleTables(db);
  return { db, store: new AgentStore(db) };
}

/** The tables of the activity index, as the app makes them. */
const activityTables = (db) => new ActivityStore(db);

/** `repositories` is the list of `{ key, projectIds }`. */
function memoryWorld({ repositories = [], projects = ['shop', 'api'] } = {}) {
  const { db, store } = agentDatabase();
  store.insert(profile('a'), 'user');
  const list = { all: () => repositories, keysOf: (projectId) => repositories.filter((one) => one.projectIds.includes(projectId)).map((one) => one.key) };
  const memories = new AgentMemoryBook({ db, projectExists: (id) => projects.includes(id), repositories: list, ...counters() });
  return { db, store, memories };
}

/** A new folder, gone when the test ends, with these files (a name that ends in '/' is a folder). */
function folderWith(t, files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agp-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, files);
  return root;
}

function write(root, files) {
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    if (name.endsWith('/')) fs.mkdirSync(target, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, text);
    }
  }
}

/** agents.knowledge over one folder for every project, with what it tells kept. `more` replaces a dependency. */
function hubWorld(t, { files = {}, agents = [profile('a', { name: 'Ada' })], more = {} } = {}) {
  const folder = folderWith(t, files);
  const skillsRoot = folderWith(t);
  const { db, store } = agentDatabase();
  for (const one of agents) store.insert(one, 'user');
  const told = { changed: [], notified: [], errors: [] };
  const deps = {
    db,
    store,
    skillsRoot,
    foldersOf: () => [folder],
    scan: () => [],
    projectIds: () => ['shop'],
    projectExists: (id) => id === 'shop',
    titleOf: () => 'A title',
    hasSymbol: async () => true,
    shortcutChanges: () => ({}),
    mac: true,
    changed: (profileId) => told.changed.push(profileId),
    notify: (...args) => told.notified.push(args),
    log: { error: (...args) => told.errors.push(args) },
    ...counters(),
    ...more,
  };
  return { folder, skillsRoot, db, store, deps, told, hub: new AgentKnowledgeHub(deps) };
}

/** An ipcMain that keeps the handlers; `ask` calls one as a window does. */
function ipcOf(register, ...args) {
  const handlers = new Map();
  register({ handle: (channel, fn) => handlers.set(channel, fn) }, ...args);
  const ask = (channel, ...given) => handlers.get(channel)(null, ...given);
  return { handlers, ask };
}

module.exports = {
  activityTables,
  hubWorld,
  ipcOf,
  profile,
  counters,
  agentDatabase,
  memoryWorld,
  folderWith,
  write,
};
