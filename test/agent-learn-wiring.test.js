// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main.ts gives the questions that write proposals (src/main/app/agent-learn-wiring.ts): which account a question
// runs with, which messages and phases it reads, and with which CLI. Electron, the code graph and the CLI are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const paths = require('../testing/paths');

const asked = [];
const graph = { answer: 'the graph' };
const reply = { text: '{}' };

function stub(file, exports) {
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}
stub(require.resolve('electron'), { app: { getPath: () => os.tmpdir() } });
stub(paths.file('src/main/knowledge-query.ts'), { query: async () => graph.answer });
stub(paths.file('src/main/reasoning/cli-question.ts'), {
  CliQuestions: class {
    ask(question) {
      asked.push(question);
      return Promise.resolve(reply.text);
    }
  },
});

const { wireAgentLearn } = require(paths.file('src/main/app/agent-learn-wiring.ts'));

const ENTRY = (type, text) => ({ type, timestamp: '2026-01-01T00:00:00Z', message: { role: type, content: [{ type: 'text', text }] } });
const TOOL_RESULT = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'what a tool answered' }] } };

function host(more = {}) {
  const handlers = new Map();
  const world = {
    handlers,
    meta: { s1: { projectId: 'p1', name: 'Cart' } },
    rows: { s1: { sessionId: 's1', runtime: 'claude' } },
    links: [],
    linkOf: {},
    accounts: [],
    projectAccounts: {},
    open: new Map(),
    off: new Set(),
    settings: {},
    folders: [],
    root: '/nowhere/fernwood',
    plan: { ok: true, phases: [] },
    profiles: { a: { id: 'a', name: 'A', role: '', cli: 'claude', model: '', effort: '' } },
    waiting: new Map(),
    created: [],
  };
  const agents = {
    store: { get: (id) => world.profiles[id] ?? null, knowledgeCounts: () => world.waiting, links: { linkOf: (id) => world.linkOf[id] } },
    create(draft) {
      world.created.push(draft);
      return { id: 'new' };
    },
    knowledge: { memories: { inUse: () => [], list: () => [] }, skillBook: { list: () => [] }, changed: () => {} },
  };
  wireAgentLearn(
    {
      ipcMain: { handle: (channel, run) => handlers.set(channel, run) },
      dbModule: {
        database: null,
        getMeta: (id) => world.meta[id],
        getCachedSessionInfo: (id) => world.rows[id],
        getProject: (id) => (id === 'p1' ? { name: 'Fernwood Shop', root: world.root } : undefined),
        getSetting: () => world.settings,
        listProjectFolders: () => world.folders,
        listPlanLinks: () => world.links,
      },
      transcripts: { lastMessages: async (row, count, pick) => pick(world.transcript ?? [ENTRY('user', `said in ${row.sessionId}`), TOOL_RESULT], count) },
      claudeAccounts: { list: () => world.accounts.map((id) => ({ id })), has: (id) => world.accounts.includes(id), label: (id) => `“${id}”` },
      projects: { planTools: () => ({ read: () => world.plan }), claudeAccountOf: (id) => world.projectAccounts[id] ?? null },
      activeSessions: world.open,
      disabledHarnessIds: () => world.off,
      log: { error: () => {} },
      contextOf: async () => ({}),
      newOpencodeId: () => 'o',
      hideSession: () => {},
      ...more,
    },
    agents,
  );
  world.call = (channel, ...args) => handlers.get(channel)({}, ...args);
  world.prepare = (request) => world.call('prepare-agent-learn', request);
  world.send = async (request, answer) => {
    reply.text = JSON.stringify(answer);
    const { jobId } = await world.prepare(request);
    await world.call('send-agent-learn', jobId);
    return asked.at(-1);
  };
  return world;
}

const SESSION = { kind: 'session', sessionId: 's1', profileId: 'a' };

test('a session is read without what its tools answered, from its transcript', async () => {
  const world = host();
  const preview = await world.prepare(SESSION);
  assert.match(preview.text, /User: said in s1/);
  assert.ok(!preview.text.includes('what a tool answered'));
  assert.deepEqual(await world.prepare({ ...SESSION, sessionId: 'gone' }), { error: 'This session has no conversation to read yet.' });
  delete world.rows.s1;
  assert.match((await world.prepare(SESSION)).error, /no conversation/);
});

test('the account shown is the only one, else the session’s, else its project’s, else the shell’s', async () => {
  const world = host();
  const account = async (request = SESSION) => (await world.prepare(request)).account;
  assert.equal(await account(), 'the Claude account your shell uses');
  world.accounts = ['work'];
  assert.equal(await account(), 'the Claude account “work”');
  world.accounts = ['work', 'home'];
  assert.equal(await account(), 'the Claude account your shell uses');
  world.projectAccounts.p1 = 'home';
  assert.equal(await account(), 'the Claude account “home”');
  world.open.set('s1', { claudeAccount: 'work' });
  assert.equal(await account(), 'the Claude account “work”');
  world.open.set('s1', { claudeAccount: 'deleted' });
  assert.equal(await account(), 'the Claude account your shell uses');
  // A question about no session has no account of one to take.
  assert.equal(await account({ kind: 'questions', description: 'x' }), 'the Claude account your shell uses');
  assert.equal(await account({ ...SESSION, cli: 'codex' }), 'your Codex login');
  assert.equal(await account({ ...SESSION, cli: 'opencode' }), 'your OpenCode login');
});

test('the project of a session is what its record says, else the agent’s link, else none', async () => {
  const world = host();
  world.accounts = ['work', 'home'];
  world.projectAccounts.p1 = 'home';
  world.open.set('s1', {});
  world.meta = {};
  assert.match((await world.prepare(SESSION)).account, /your shell uses/);
  world.linkOf.s1 = { projectId: 'p1' };
  assert.match((await world.prepare(SESSION)).account, /“home”/);
});

test('a question about no session goes to the CLI chosen for new work, else to the first that is on', async () => {
  const world = host();
  const cli = async () => (await world.prepare({ kind: 'questions', description: 'x' })).cli;
  assert.equal(await cli(), 'claude');
  world.settings = { workSessionsProvider: 'codex' };
  assert.equal(await cli(), 'codex');
  world.off.add('codex');
  assert.equal(await cli(), 'claude');
  world.off.add('claude');
  assert.equal(await cli(), 'opencode');
  world.off.add('opencode');
  assert.match((await world.prepare({ kind: 'questions', description: 'x' })).error, /turned off/);
});

test('a phase is closed when done or archived, and its sessions are those linked to it or to an item', async () => {
  const world = host();
  const request = { kind: 'lessons', projectId: 'p1', phaseId: 'f', profileId: 'a' };
  world.plan = { error: 'no plan' };
  assert.equal((await world.prepare(request)).error, 'There is no such phase.');
  const phase = { id: 'f', title: 'Checkout', done: false, items: [{ id: 'i', text: 'Pay', done: true }] };
  world.plan = { ok: true, phases: [phase] };
  assert.match((await world.prepare(request)).error, /done or archived/);
  phase.archivedAt = '2026-01-01';
  world.rows.s2 = { sessionId: 's2', runtime: 'claude' };
  world.links = [{ entryId: 'i', sessionId: 's1' }, { entryId: 'f', sessionId: 's1' }, { entryId: 'other', sessionId: 's9' }, { sessionId: 's8' }, { entryId: 'f', sessionId: 's2' }, { entryId: 'x', sessionId: 'unknown' }];
  world.waiting = new Map([['a', { proposals: 0 }]]);
  const question = await world.send(request, { lessons: [] });
  assert.equal(question.user.match(/### Session:/g).length, 2);
  assert.match(question.user, /### Session: Cart\nUser: said in s1/);
  assert.equal(question.askedFor, 's2', 'the latest linked session that is known');
});

test('from a project, its folder and the attached ones are read once, with the history and the graph', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-wiring-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = { ...process.env, HOME: root, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1' };
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, in a temporary folder
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.test', ...args], { cwd: root, env });
  git('init', '-q');
  git('commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'Add the cart');
  const world = host();
  world.root = root;
  world.folders = [{ path: root }];
  const draft = { name: 'Shop', commands: [], memories: [] };
  const request = { kind: 'project', projectId: 'p1' };
  graph.answer = 'routes of the shop';
  const first = await world.send(request, draft);
  const name = path.basename(root);
  assert.equal(first.user.split(`BEGIN ${name}/git history`).length, 2);
  assert.match(first.user, /\d{4}-\d\d-\d\d Add the cart/);
  assert.match(first.user, /routes of the shop/);
  graph.answer = { modules: ['checkout'] };
  assert.match((await world.send(request, draft)).user, /\{"modules":\["checkout"\]\}/);
  assert.equal((await world.prepare({ kind: 'project', projectId: 'gone' })).error, 'There is no such project.');

  reply.text = JSON.stringify(draft);
  const { jobId } = await world.prepare(request);
  await world.call('send-agent-learn', jobId);
  assert.deepEqual(await world.call('apply-agent-learn', jobId, { kind: 'create', name: 'Shop', role: '', commands: [], memories: [] }), { ok: true, profileId: 'new' });
  assert.equal(world.created.length, 1);
});

test('an agent with as many proposals as it can hold is asked nothing more', async () => {
  const world = host();
  world.waiting = new Map([['a', { proposals: 20 }]]);
  assert.match((await world.prepare(SESSION)).error, /wait for you already/);
});

test('a session that leaves the lists while the sessions of a phase are read gives no words', async () => {
  let rows;
  const world = host({
    transcripts: {
      async lastMessages(row, count, pick) {
        delete rows.s2;
        return pick([ENTRY('user', `said in ${row.sessionId}`)], count);
      },
    },
  });
  rows = world.rows;
  rows.s2 = { sessionId: 's2', runtime: 'claude' };
  world.links = [
    { entryId: 'f', sessionId: 's1' },
    { entryId: 'f', sessionId: 's2' },
  ];
  world.plan = { ok: true, phases: [{ id: 'f', title: 'Checkout', done: true, items: [] }] };
  const question = await world.send({ kind: 'lessons', projectId: 'p1', phaseId: 'f', profileId: 'a' }, { lessons: [] });
  assert.equal(question.user.match(/### Session:/g).length, 1);
  assert.ok(!question.user.includes('said in s2'));
});
