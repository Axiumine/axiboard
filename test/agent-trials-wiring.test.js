// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials put together with the app (src/main/app/agent-trials-wiring.ts) and what a window asks of them
// (src/main/agents/trials/ipc.ts). The shell is replaced: nothing is started.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { ownHome, repository, commit, fakeAgents, ended, claudeSaid, git, src } = require('./helpers/agent-trials-world');

const specs = [];
let answer = (spec) => ended({ stdout: spec.cwd });
const shell = paths.file('src/main/shell-run.ts');
require.cache[shell] = {
  id: shell,
  filename: shell,
  loaded: true,
  exports: {
    runThroughShell: async (spec) => {
      specs.push(spec);
      return answer(spec);
    },
  },
};
const { wireAgentTrials } = src('app/agent-trials-wiring.ts');
const { TrialStore } = src('agents/trials/store.ts');
const { ActivityStore } = src('activity/store.ts');
const { SessionPullRequests } = src('session-pull-requests.ts');

const posix = process.platform !== 'win32';

/** The app around the trials, with a project whose own folder is not a repository and one that is attached. */
async function app({ prepare, accounts = ['work', 'mine'], projectAccount = null, envFiles = async () => ['/env/local.sh'] } = {}) {
  const home = ownHome();
  const folder = await repository(path.join(home, 'fernwood-shop'));
  await commit(folder, { 'src/limit.js': 'export const over = (a) => a > 1;\n' }, 'limit');
  const plain = path.join(home, 'notes');
  fs.mkdirSync(plain);
  const { agents, database } = fakeAgents(path.join(home, 'user-data'));
  const userDataDir = path.join(home, 'user-data');
  // The app's database has them from its start (db.ts).
  assert.ok([new ActivityStore(database), new SessionPullRequests(database)].every(Boolean));
  prepare?.({ database, userDataDir });
  const handlers = new Map();
  const errors = [];
  const quits = [];
  const contexts = [];
  const trials = wireAgentTrials({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    agents,
    db: {
      database,
      getProject: (id) => (id === 'p1' ? { id, root: plain } : null),
      listProjectFolders: () => [{ path: folder }, { path: folder }],
    },
    userDataDir,
    contextOf: async (sessionId, cli) => {
      contexts.push([sessionId, cli]);
      return { launch: { shell: '/bin/zsh', accountPrefix: 'computer; ', envFiles: ['/computer.sh'] }, env: { HOME: home } };
    },
    claudeAccounts: { has: (id) => accounts.includes(id), configDir: (id) => `/accounts/${id}` },
    projects: { claudeAccountOf: () => projectAccount, envFilesFor: envFiles },
    isCliEnabled: () => true,
    notify: () => {},
    onQuit: (stop) => quits.push(stop),
    newOpencodeId: () => 'ses_1',
    hideSession: () => {},
    tmpDir: home,
    log: { error: (...args) => errors.push(args) },
  });
  const agent = agents.create({ name: 'Cart fixer', claudeConfigDir: 'mine', instructions: 'One.' });
  const ask = (channel, ...args) => handlers.get(channel)(null, ...args);
  const settled = async () => {
    while (trials.overview(agent.id).busyWith !== null) await new Promise((resolve) => setImmediate(resolve));
  };
  return { home, folder, plain, userDataDir, database, agents, agent, trials, ask, errors, quits, contexts, settled };
}

const calibrated = async (world) => {
  specs.length = 0;
  answer = () => claudeSaid('{"verdict":"pass"}');
  assert.deepEqual(await world.ask('start-agent-calibration', world.agent.id, 'p1', world.folder), { ok: true });
  await world.settled();
  return specs[0];
};

test('cases and calibrations run in the repositories of a project, and the trials are the agents’', async () => {
  const world = await app();
  assert.deepEqual(await world.ask('get-agent-trial-folders', 'p1'), [world.folder]);
  assert.deepEqual(await world.ask('get-agent-trial-folders', 'gone'), []);
  assert.equal(world.agents.trials, world.trials);
});

test('a CLI of a trial starts with the project’s environment files and Claude account, else the agent’s', { skip: !posix }, async () => {
  const first = await calibrated(await app({ projectAccount: 'work' }));
  assert.deepEqual(first.launch.envFiles, ['/env/local.sh']);
  assert.equal(first.launch.accountPrefix, "export CLAUDE_CONFIG_DIR='/accounts/work'; ");
  const world = await app();
  assert.equal((await calibrated(world)).launch.accountPrefix, "export CLAUDE_CONFIG_DIR='/accounts/mine'; ");
  assert.deepEqual(world.contexts[0], ['agent:trial', 'claude']);
});

test('an account that is not known leaves the computer’s, and unreadable env files are logged', async () => {
  const world = await app({
    accounts: [],
    envFiles: async () => {
      throw new Error('cannot read');
    },
  });
  const spec = await calibrated(world);
  assert.equal(spec.launch.accountPrefix, 'computer; ');
  assert.deepEqual(spec.launch.envFiles, []);
  assert.match(String(world.errors[0][0]), /env files of a trial/);
});

test('what the last start left is removed, and its runs are failed', async () => {
  const world = await app({
    prepare({ database, userDataDir }) {
      fs.mkdirSync(path.join(userDataDir, 'agent-trials', 'old', 'tree'), { recursive: true });
      new TrialStore(database).saveRun('trials', { id: 'r', profileId: 'gone', state: 'running', startedAt: 'x' });
    },
  });
  assert.equal(fs.existsSync(path.join(world.userDataDir, 'agent-trials')), false);
  assert.equal(new TrialStore(world.database).latestRun('gone').state, 'failed');
  assert.deepEqual(world.errors, []);
});

test('a folder that cannot be removed does not leave a run going for ever', async () => {
  const rm = fs.rmSync;
  const world = await app({
    prepare({ database }) {
      new TrialStore(database).saveRun('trials', { id: 'r', profileId: 'gone', state: 'running', startedAt: 'x' });
      fs.rmSync = () => {
        throw new Error('EACCES');
      };
    },
  }).finally(() => (fs.rmSync = rm));
  assert.equal(new TrialStore(world.database).latestRun('gone').state, 'failed');
  assert.equal(world.errors.length, 1);
});

test('quitting the app stops what runs', async () => {
  const world = await app();
  specs.length = 0;
  let killed = false;
  answer = (spec) =>
    new Promise((resolve) => {
      spec.onKill(() => {
        killed = true;
        resolve(ended({ cancelled: true }));
      });
      world.quits[0]();
    });
  await world.ask('start-agent-calibration', world.agent.id, 'p1', world.folder);
  await world.settled();
  assert.equal(killed, true);
});

test('the channels answer as the service does', async () => {
  const world = await app();
  const { ask, folder, agent } = world;
  const draft = { name: 'n', request: 'r', projectId: 'p1', folder, commit: 'HEAD', expectations: [{ kind: 'present', text: 't' }] };
  assert.deepEqual(await ask('save-agent-trial', agent.id, draft), { ok: true });
  const overview = await ask('get-agent-trials', agent.id);
  assert.equal(overview.cases.length, 1);
  assert.deepEqual(await ask('propose-agent-instructions', agent.id, 'Two.'), { ok: true });
  assert.equal((await ask('plan-agent-trials', agent.id)).sessions, 2);
  assert.deepEqual(await ask('plan-agent-calibration', agent.id, 'p1', folder), { cli: 'claude', model: '', questions: 2 });
  answer = () => claudeSaid('t');
  assert.deepEqual(await ask('start-agent-trials', agent.id), { ok: true });
  await world.settled();
  assert.deepEqual(await ask('stop-agent-trials'), { ok: true });
  // Only a true yes adopts: anything else a page sends discards.
  assert.deepEqual(await ask('decide-agent-trials', agent.id, 'yes'), { ok: true });
  assert.equal(world.agents.store.get(agent.id).instructions, 'One.');
  await ask('propose-agent-instructions', agent.id, 'Two.');
  assert.deepEqual(await ask('decide-agent-proposal', agent.id, 1), { ok: true });
  assert.equal(world.agents.store.get(agent.id).instructions, 'One.');
  await ask('propose-agent-instructions', agent.id, 'Two.');
  await ask('decide-agent-proposal', agent.id, true);
  assert.equal(world.agents.store.get(agent.id).instructions, 'Two.');
  assert.deepEqual(await ask('remove-agent-trial', overview.cases[0].id), { ok: true });
  assert.deepEqual(await ask('get-agent-results', agent.id), []);
});

test('a case is drafted from a page’s request, with its base only when one is given', async () => {
  const world = await app();
  const { ask, folder } = world;
  const request = { projectId: 'p1', folder, head: 'HEAD', title: 'Limit' };
  const parent = await git(['rev-parse', 'HEAD^'], folder);
  assert.equal((await ask('draft-agent-trial', request)).commit, parent);
  await git(['update-ref', 'refs/remotes/origin/main', parent], folder);
  assert.equal((await ask('draft-agent-trial', { ...request, base: 'main' })).commit, parent);
  assert.match((await ask('draft-agent-trial', { ...request, head: '--upload-pack=x' })).error, /not a commit/);
});

test('what a page sends that is not a request is answered with the reason, never thrown', async () => {
  const { ask, agent } = await app();
  for (const value of [undefined, '', 5, 'a\u0000b', 'x'.repeat(4097)]) {
    assert.deepEqual(await ask('get-agent-trials', value), { error: 'This is not a request of the trials.' });
  }
  assert.match((await ask('draft-agent-trial', null)).error, /not a request/);
  assert.match((await ask('save-agent-trial', agent.id, {})).error, /name/);
  assert.match((await ask('start-agent-calibration', agent.id, 'p1', '')).error, /not a request/);
});
