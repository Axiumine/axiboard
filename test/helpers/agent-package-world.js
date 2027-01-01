// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The export and import of agents put together as the app does (app/agent-package-wiring.ts), on the real stores of the
// agents: one project, with an attached folder, a window whose dialog answers what the test says, and a home of its own.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');
const { CATALOG } = require('./agent-profiles-world');

const { AgentCatalog } = require(paths.file('src/main/agents/catalog.ts'));
const { createAgents } = require(paths.file('src/main/app/agents-wiring.ts'));
const { registerAgentPackages } = require(paths.file('src/main/app/agent-package-wiring.ts'));
const { repositoryKeyOf } = require(paths.file('src/main/agents/repository-key.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const plain = (value) => JSON.parse(JSON.stringify(value));

function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-export-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

/** The app with one project, a window whose dialog answers `chosen`, and a home of its own. */
function setup(t, { catalog, projects = [{ id: 'p1', name: 'Fernwood Shop' }], squads = [] } = {}) {
  const root = temp(t);
  const [home, project, attached, out] = ['home', 'fernwood-shop', 'lantern-infra', 'out'].map((name) => path.join(root, name));
  for (const dir of [home, project, attached, out]) fs.mkdirSync(dir);
  const before = process.env.HOME;
  process.env.HOME = home;
  t.after(() => {
    process.env.HOME = before;
  });
  const database = memoryDatabase();
  createScheduleTables(database);
  const db = {
    database,
    getSetting: () => ({}),
    getMeta: () => null,
    getCachedSessionInfo: () => null,
    getProject: (id) => (projects.some((one) => one.id === id) ? { id, root: project } : null),
    getTrack: () => null,
    listProjects: () => projects,
    listProjectFolders: () => [{ path: attached }, { path: project }],
  };
  const handlers = new Map();
  const ipcMain = { handle: (channel, fn) => handlers.set(channel, fn) };
  const events = [];
  const isCliEnabled = () => true;
  const quiet = () => {};
  const sessions = new Map();
  const app = { userDataDir: path.join(root, 'data'), log: { info: quiet, warn: quiet, error: quiet }, notifications: { send: quiet }, addSink: quiet };
  const agents = createAgents({ ipcMain, db, catalog: new AgentCatalog(CATALOG), squads, ...app, activeSessions: sessions, emit: (...args) => events.push(args), isCliEnabled, isClaudeAccount: () => true, schedulesChanged: quiet });
  // The trials are wired apart (app/agent-trials-wiring.ts): none is running.
  agents.trials = { overview: () => ({ busyWith: null }) };
  const world = { sessions, root, home, project, attached, out, database, agents, events, chosen: out, canceled: false, window: {}, dialogs: [] };
  registerAgentPackages({
    ipcMain,
    agents,
    db,
    dialog: {
      showOpenDialog: async (win, options) => {
        world.dialogs.push([win, options]);
        return { canceled: world.canceled, filePaths: world.chosen ? [world.chosen] : [] };
      },
      showSaveDialog: async (win, options) => {
        world.dialogs.push([win, options]);
        return { canceled: world.canceled, filePath: world.chosen };
      },
    },
    windowOf: (sender) => (sender === 'gone' ? null : world.window),
    isCliEnabled,
    codexHarness: () => catalog,
  });
  world.ask = async (channel, ...args) => plain(await handlers.get(channel)({ sender: 'page' }, ...args));
  world.askFrom = async (event, channel, ...args) => plain(await handlers.get(channel)(event, ...args));
  return world;
}

/** An agent with a bit of everything, some of it that must not leave. */
function full({ agents, home, project, attached }) {
  const made = agents.create({ name: 'Reviewer', role: 'Reviews', instructions: `Look in ${project} and ${attached} and ${home}/notes.`, permissions: { dangerouslySkipPermissions: true } });
  const { actions, skillBook, memories } = agents.knowledge;
  actions.save(made.id, { name: 'Check', prompt: 'check it', opens: 'session' });
  skillBook.save(made.id, { name: 'ship', description: 'Ships', body: 'Ship it.' });
  memories.add(made.id, { kind: 'lesson', text: 'Small steps' });
  return made;
}

const PEOPLE = { profileId: '', projectId: 'p1', sessionId: 's1' };
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

/** The memory of `seasoned`: in use and waiting, out of date, of a project, of a repository and of everywhere. */
function remember({ memories }, id, repository) {
  const pinned = memories.add(id, { kind: 'preference', text: 'Round to thousands', pinned: true, evidence: ['src/report.js'] });
  const here = memories.add(id, { kind: 'fact', text: 'The books close on Friday', projectId: 'p1' });
  memories.add(id, { text: 'Lanterns are counted by the box', repository });
  const old = memories.add(id, { text: 'The ledger is in ledger.csv', projectId: 'p1' });
  memories.setStale(old.id, 'file not found: ledger.csv');
  memories.setIgnored(old.id, ['file:ledger.csv']);
  const from = { ...PEOPLE, profileId: id };
  memories.proposeChange(from, here.id, { text: 'The books close on Monday' });
  memories.propose(from, { text: `The key is ${TOKEN}` });
  return { pinned, here };
}

/** A skill with files in use and with a change that waits, one that is off, and one that only waits. */
function learn({ skillBook }, id) {
  const files = [
    { path: 'run.sh', text: `echo ${TOKEN}` },
    { path: 'sheets/notes.txt', text: 'Ask jo@example.org' },
  ];
  const audit = skillBook.install(id, { name: 'audit', description: 'Audits "all": the books', body: 'Read them.', files }, 'the finance team', { used: 3, lastUsedAt: '2026-02-03T04:05:06.000Z' });
  skillBook.propose(id, 's1', { name: 'audit', description: 'Audits "all": the books', body: 'Read them twice.' }, 'twice');
  const off = skillBook.save(id, { name: 'tally', description: 'Tallies', body: 'Count.' });
  skillBook.setOn(off.id, false);
  skillBook.propose(id, 's1', { name: 'forecast', description: 'Forecasts', body: 'Guess well.' });
  return audit;
}

/**
 * An agent of the catalog that has lived: its settings changed, two versions of its instructions, actions with and
 * without keys, the skills of `learn` and the memory of `remember`, used once.
 */
function seasoned({ agents, attached }) {
  const { id } = agents.adopt('financial-analyst');
  agents.update(id, { instructions: 'Read the numbers twice.', model: 'opus', effort: 'high', permissions: { permissionMode: 'plan', dangerouslySkipPermissions: true }, toolGroups: ['read', 'plan'], callable: false, proposes: false });
  const { actions, skillBook, memories } = agents.knowledge;
  actions.save(id, { name: 'Close', prompt: 'Close the month.', opens: 'session', shortcut: 'Ctrl+Alt+KeyK' });
  actions.save(id, { name: 'Sum', prompt: 'Sum it up.', opens: 'ask' });
  learn({ skillBook }, id);
  remember({ memories }, id, repositoryKeyOf(attached));
  agents.noteUse(id);
  return agents.store.get(id);
}

/** The export of a seasoned agent, in a folder, and the computer it came from. */
async function exported(t, prepare = () => {}) {
  const from = setup(t);
  prepare(from);
  const agent = seasoned(from);
  const { hash } = await from.ask('preview-agent-export', agent.id, 'all');
  const { folder } = await from.ask('save-agent-export', agent.id, 'all', hash);
  return { from, agent, folder };
}

/** The import of `folder` on a computer of its own. */
async function brought(t, folder, { asItWas = true, projects, prepare = () => {} } = {}) {
  const to = setup(t, { projects });
  prepare(to);
  to.chosen = folder;
  const preview = await to.ask('pick-agent-import', 'folder');
  const answer = await to.ask('import-agent', preview.token, asItWas);
  return { to, preview, answer, id: answer.id, knowledge: to.agents.knowledge };
}

const remote = (dir, url) => {
  fs.mkdirSync(path.join(dir, '.git'));
  fs.writeFileSync(path.join(dir, '.git', 'config'), `[remote "origin"]\n\turl = ${url}\n`);
};

module.exports = { plain, temp, setup, full, seasoned, exported, brought, remote, TOKEN };
