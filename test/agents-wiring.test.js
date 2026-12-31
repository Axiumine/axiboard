// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as the app puts them together (src/main/app/agents-wiring.ts): what the launches read of the app (the
// scheduled tasks, who started a session, the files of the sessions that are there) and what the memory, skills and
// actions read of it. On Node's own SQLite, with folders of its own.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { fakeIpc } = require('../testing/fake-ipc');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { setup: knowledgeGraph, graphOn } = require('../testing/knowledge-rig');

const { createAgents, defaultCliOf } = require(paths.file('src/main/app/agents-wiring.ts'));
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { createAgentPrompts } = require(paths.file('src/main/schedules/agent-prompts.ts'));
const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));

const HOUR_AGO = new Date(Date.now() - 3_600_000);

function wired(t, { cached = {}, meta = {}, before = () => {}, database = memoryDatabase() } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-agents-wiring-'));
  const own = { HOME: 'home', CODEX_HOME: 'codex', CLAUDE_CONFIG_DIR: 'claude', XDG_CONFIG_HOME: 'config', XDG_DATA_HOME: 'share' };
  const saved = Object.keys(own).map((name) => [name, process.env[name]]);
  for (const [name, folder] of Object.entries(own)) process.env[name] = path.join(base, folder);
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    fs.rmSync(base, { recursive: true, force: true });
  });
  const root = path.join(base, 'lantern-infra');
  const attached = path.join(base, 'tidewater-api');
  for (const folder of [root, attached]) fs.mkdirSync(folder);
  const userDataDir = path.join(base, 'data');
  const contextDir = path.join(userDataDir, 'agent-context');
  before({ userDataDir, contextDir, root });
  createScheduleTables(database);
  const ipc = fakeIpc();
  const seen = { events: [], sinks: [], errors: [], sent: [], paused: 0 };
  const active = new Map();
  const agents = createAgents({
    ipcMain: ipc.ipcMain,
    db: {
      database,
      getSetting: () => ({}),
      getMeta: (id) => meta[id] ?? null,
      getCachedSessionInfo: (id) => cached[id] ?? null,
      getProject: (id) => (id === 'p1' ? { id, root } : null),
      getTrack: () => null,
      listProjectFolders: () => [{ path: attached }, { path: root }],
      listProjects: () => [{ id: 'p1' }],
    },
    userDataDir,
    notifications: { send: (...args) => seen.sent.push(args) },
    log: { warn: () => {}, error: (...args) => seen.errors.push(args.map(String).join(' ')) },
    activeSessions: active,
    emit: (...args) => seen.events.push(args),
    isCliEnabled: () => true,
    isClaudeAccount: () => true,
    schedulesChanged: () => {},
    addSink: (sink) => seen.sinks.push(sink),
  });
  const ask = (channel, ...args) => ipc.invoke(channel, ...args);
  const launch = (options, { sessionId = 's1', event = null, isNew = true } = {}) =>
    agentLaunches.withAgent({ sessionId, isNew, event, projectPath: root, deps: { DEFAULT_HARNESS: 'claude', getMeta: (id) => meta[id] ?? null } }, { isPlainTerminal: false, cachedSession: null, startFresh: isNew, sessionOptions: options, projectEnv: {} });
  return { agents, ask, ipc, seen, active, database, root, attached, userDataDir, contextDir, launch, base };
}

test('the CLI of a new session is the user’s choice while it is on, else the first that is', () => {
  const of = (setting, on) => defaultCliOf({ db: { getSetting: () => setting }, isCliEnabled: (cli) => on.includes(cli) });
  assert.equal(of({ workSessionsProvider: 'opencode' }, ['claude', 'opencode']), 'opencode');
  assert.equal(of({ workSessionsProvider: 'opencode' }, ['codex']), 'codex');
  assert.equal(of(null, []), 'claude');
});

test('an agent starts with its context in the data folder, and the window is told of a resume without it', (t) => {
  const app = wired(t);
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  const started = app.launch({ agentProfileId: agent.id });
  assert.equal(started.sessionOptions.agentStart.file, path.join(app.contextDir, 's1.md'));
  agentLaunches.started('s1', started.agentLink);
  assert.deepEqual(app.ask('get-agent-context', agent.id, 'p1').memoryBudget > 0, true);
  app.ask('set-agent-profile-status', agent.id, 'archived');
  app.launch({}, { isNew: false, event: {} });
  assert.deepEqual(
    app.seen.events.filter(([name]) => name === 'status-update'),
    [['status-update', 'Resumed without its agent. The agent Reviewer is archived. Restore it before you start a session with it.', 'done']],
  );
});

test('the limit of the session that started one holds, as the database says who started it', (t) => {
  const app = wired(t, { meta: { child: { launchedBy: 'lead' } } });
  const reader = app.ask('create-agent-profile', { name: 'Reader' });
  app.ask('update-agent-profile', reader.id, { toolGroups: ['read'] });
  const other = app.ask('create-agent-profile', { name: 'Other' });
  agentLaunches.started('lead', app.launch({ agentProfileId: reader.id }, { sessionId: 'lead' }).agentLink);
  const called = app.launch({ agentProfileId: other.id, launch: { launchedBy: 'child' } }, { sessionId: 's2' });
  assert.deepEqual(called.agentLink.toolLimit, ['read']);
});

function task(database, id, { agentProfileId, approval = null, prompt = 'Check the build', sessionConfig = null }) {
  database.prepare('INSERT INTO schedules (id, name, prompt, every, created, agentProfileId, agentApproval, sessionConfig) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, id, prompt, 'day', '', agentProfileId, approval && JSON.stringify(approval), sessionConfig && JSON.stringify(sessionConfig));
}

test('a task is the user’s only while its prompt is not one a session wrote', (t) => {
  const app = wired(t);
  const approval = { by: 'user', permissions: {}, toolLimit: null };
  task(app.database, 'mine', { agentProfileId: 'a', approval, sessionConfig: { claude: { model: 'opus' } } });
  task(app.database, 'theirs', { agentProfileId: 'a', approval });
  task(app.database, 'bare', { agentProfileId: 'a' });
  createAgentPrompts(app.database).mark('theirs', 'Check the build');
  assert.deepEqual(agentLaunches.scheduled('mine'), { profileId: 'a', bySession: false, config: { claude: { model: 'opus' } } });
  assert.equal(agentLaunches.scheduled('theirs').bySession, true);
  assert.equal(agentLaunches.scheduled('bare').bySession, true);
  assert.equal(agentLaunches.scheduled('none'), null);
});

test('at the start, the files of the sessions that are gone are removed and those of indexed ones stay', (t) => {
  const app = wired(t, {
    cached: { indexed: {} },
    before: ({ contextDir }) => {
      fs.mkdirSync(contextDir, { recursive: true });
      for (const id of ['indexed', 'gone']) {
        fs.writeFileSync(path.join(contextDir, `${id}.md`), id);
        fs.utimesSync(path.join(contextDir, `${id}.md`), HOUR_AGO, HOUR_AGO);
      }
    },
  });
  assert.deepEqual(fs.readdirSync(app.contextDir), ['indexed.md']);
});

test('later, a change of the lists removes the files of the sessions that are gone, after a while', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = wired(t, { cached: { indexed: {} } });
  fs.mkdirSync(app.contextDir, { recursive: true });
  for (const id of ['open', 'indexed', 'real', 'launched', 'gone']) {
    fs.writeFileSync(path.join(app.contextDir, `${id}.md`), id);
    fs.utimesSync(path.join(app.contextDir, `${id}.md`), HOUR_AGO, HOUR_AGO);
  }
  app.active.set('open', {});
  app.active.set('temp', { realSessionId: 'real', launchedAs: 'launched' });
  app.seen.sinks.forEach((sink) => sink('projects-changed', []));
  t.mock.timers.tick(60_000);
  assert.deepEqual(fs.readdirSync(app.contextDir).sort(), ['indexed.md', 'launched.md', 'open.md', 'real.md']);
});

test('the windows are told of an agent’s session that ends', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const app = wired(t);
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  agentLaunches.started('s1', app.launch({ agentProfileId: agent.id }).agentLink);
  app.seen.events.length = 0;
  app.seen.sinks.forEach((sink) => sink('process-exited', ['s1']));
  t.mock.timers.tick(500);
  assert.deepEqual(app.seen.events, [['agent-profiles-changed', agent.id]]);
});

test('a folder of context files that cannot be cleaned is logged and does not stop the start', (t) => {
  const app = wired(t, {
    before: ({ contextDir }) => {
      const stuck = path.join(contextDir, 'stuck.md');
      fs.mkdirSync(stuck, { recursive: true });
      fs.utimesSync(stuck, HOUR_AGO, HOUR_AGO);
    },
  });
  assert.match(app.seen.errors[0], /the old context files could not be removed/);
});

test('the open sessions of an agent are those that run, under the id their conversation has', (t) => {
  const app = wired(t, { meta: { real: { name: 'By the user' } }, cached: { plain: { aiTitle: 'From the transcript' } } });
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  for (const id of ['real', 'plain', 'ended']) agentLaunches.started(id, app.launch({ agentProfileId: agent.id }, { sessionId: id }).agentLink);
  app.active.set('temp', { realSessionId: 'real', _titleAttention: true });
  app.active.set('plain', { _needsAttention: true });
  app.active.set('ended', { exited: true });
  const { rows } = app.agents.sessions(agent.id, 0);
  const shown = Object.fromEntries(rows.map((row) => [row.sessionId, [row.title, row.running, row.attention]]));
  assert.deepEqual([shown.real, shown.plain, shown.ended[1]], [['By the user', true, true], ['From the transcript', true, true], false]);
});

test('the skills offered for import are those of the project’s folder and attached ones', (t) => {
  const app = wired(t);
  const skill = path.join(app.attached, '.claude', 'skills', 'release');
  fs.mkdirSync(skill, { recursive: true });
  fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: release\ndescription: How to release\n---\nSteps.\n');
  const found = app.ask('get-importable-skills', 'p1');
  assert.ok(
    found.some((one) => one.name === 'release'),
    JSON.stringify(found),
  );
  assert.ok(Array.isArray(app.ask('get-importable-skills', null)));
});

test('a shortcut of an action is checked against the app’s own', (t) => {
  const app = wired(t);
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  const saved = app.ask('save-agent-action', agent.id, { name: 'Review', prompt: 'Review the diff', shortcut: `${process.platform === 'darwin' ? 'Cmd' : 'Ctrl'}+Alt+Shift+Digit9` });
  assert.equal(saved.profileId, agent.id, JSON.stringify(saved));
});

test('a memory that names a symbol is checked against the code graphs of the project’s folders', async (t) => {
  const app = wired(t);
  const graph = knowledgeGraph({ projects: { p1: [app.root] }, handlers: { search_graph: () => ({ total: 0 }) } });
  graphOn(graph.db, 'p1', { names: { [app.root]: 'lantern' } });
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  const entry = app.ask('add-agent-memory', agent.id, { text: 'Call `parseLanternConfig()` first', projectId: 'p1' });
  assert.ok(entry.id, JSON.stringify(entry));
  await app.agents.knowledge.checks.all(agent.id, 'p1');
  assert.deepEqual(
    graph.client.calls.map((call) => [call.tool, call.args.name_pattern, call.args.project]),
    [['search_graph', '^parseLanternConfig$', 'lantern']],
  );
  assert.match(app.agents.knowledge.memories.get(entry.id).staleReason, /parseLanternConfig/);
});

test('a graph that cannot be asked says nothing of a symbol', async (t) => {
  const app = wired(t);
  knowledgeGraph({ projects: {} }).db.getProject = () => {
    throw new Error('closed');
  };
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  const entry = app.ask('add-agent-memory', agent.id, { text: 'Call `parseLanternConfig()` first', projectId: 'p1' });
  await app.agents.knowledge.checks.all(agent.id, 'p1');
  assert.equal(app.agents.knowledge.memories.get(entry.id).staleReason, '');
});

test('a proposal of a session is told in a notification', (t) => {
  const app = wired(t);
  const agent = app.ask('create-agent-profile', { name: 'Reviewer' });
  app.agents.knowledge.propose({ profileId: agent.id, sessionId: 's1' }, 'memory', () => ({ ok: true }));
  assert.equal(app.seen.sent[0][1].title, 'Reviewer: something to review');
  assert.deepEqual(app.agents.knowledge.moves.projectIds(), ['p1']);
  assert.deepEqual(app.agents.knowledge.report.foldersOf('p1'), [app.root, app.attached]);
  assert.deepEqual(app.agents.knowledge.report.foldersOf('none'), []);
});
