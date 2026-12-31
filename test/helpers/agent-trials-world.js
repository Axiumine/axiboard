// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trials of the agents over real git in temporary folders, the real agents on Node's own SQLite, and a CLI that is
// made up: nothing of claude, codex or opencode is ever started.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const src = (file) => require(paths.file(`src/main/${file}`));
const { createAgents } = src('app/agents-wiring.ts');
const { createScheduleTables } = src('db-schema-projects.ts');
const { run: git } = src('git-exec.ts');
const { AgentTrials } = src('agents/trials/service.ts');
const { TrialStore } = src('agents/trials/store.ts');

/** A HOME of the test's own, and a git that reads no configuration of the computer. */
function ownHome() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-trials-')));
  Object.assign(process.env, {
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_DATA_HOME: path.join(home, 'data'),
    CODEX_HOME: path.join(home, 'codex'),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.invalid',
  });
  return home;
}

function write(folder, files) {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
    fs.writeFileSync(path.join(folder, name), text);
  }
}

/** Writes the files and commits them; the commit's full id. */
async function commit(folder, files, subject = 'change') {
  write(folder, files);
  await git(['add', '-A', '-f'], folder);
  await git(['commit', '-q', '--allow-empty', '-m', subject], folder);
  return git(['rev-parse', 'HEAD'], folder);
}

async function repository(folder, files = { 'src/cart.js': 'export const total = 1;\n' }) {
  fs.mkdirSync(folder, { recursive: true });
  await git(['init', '-q', '-b', 'main'], folder);
  await commit(folder, files, 'start');
  return folder;
}

const ended = (more = {}) => ({ code: 0, stdout: '', stderr: '', timedOut: false, cancelled: false, ...more });
const claudeSaid = (text) => ended({ stdout: `${JSON.stringify({ type: 'result', subtype: 'success', result: text })}\n` });

const kindOf = (spec) => {
  if (spec.typed !== undefined) return 'command';
  if (spec.args.includes('delete')) return 'forget';
  if (spec.args.includes('--safe-mode') || spec.args.includes('axiboard reasoning')) return 'question';
  return 'session';
};

/**
 * The computer: every run is kept, and answered by `on[kind]`. By default a session writes a file in its worktree, a
 * command passes and a question is told "pass".
 */
function fakeMachine(home) {
  const runs = [];
  const hidden = [];
  const errors = [];
  const launched = [];
  const on = {
    session(spec) {
      write(spec.cwd, { 'src/cart.js': 'export const total = 2;\n' });
      return claudeSaid('Done.');
    },
    command: () => ended({ stdout: 'ok' }),
    question: () => claudeSaid(JSON.stringify({ pass: true, reason: 'Fine.', verdict: 'pass', findings: [] })),
    forget: () => ended(),
  };
  let ids = 0;
  const machine = {
    async run(spec) {
      const kind = kindOf(spec);
      runs.push({ kind, ...spec });
      return on[kind](spec);
    },
    async launchFor(cli, place) {
      launched.push({ cli, ...place });
      return { launch: { shell: '/bin/sh' }, env: { HOME: home, XDG_CONFIG_HOME: path.join(home, 'config') } };
    },
    newOpencodeId: () => {
      ids += 1;
      return `ses_${ids}`;
    },
    hideSession: (id) => hidden.push(id),
    tmpDir: home,
    log: { error: (...args) => errors.push(args) },
    platform: 'linux',
  };
  return { machine, on, runs, hidden, errors, launched, of: (kind) => runs.filter((one) => one.kind === kind) };
}

/** The real agents on a database of their own. */
function fakeAgents(userDataDir) {
  const database = memoryDatabase();
  createScheduleTables(database);
  const events = [];
  const agents = createAgents({
    userDataDir,
    ipcMain: { handle: () => {} },
    db: { database, getSetting: () => ({}), getMeta: () => null, getCachedSessionInfo: () => null, getProject: () => null, getTrack: () => null },
    activeSessions: new Map(),
    emit: (...args) => events.push(args),
    isCliEnabled: () => true,
    isClaudeAccount: () => true,
    schedulesChanged: () => {},
    notifications: { send: () => {} },
    log: { warn: () => {}, error: () => {} },
    addSink: () => {},
  });
  return { agents, database, events };
}

/** A project "p1" of one repository, an agent, and the trials of it. */
async function trialsWorld() {
  const home = ownHome();
  const folder = await repository(path.join(home, 'fernwood-shop'));
  const { agents, database, events } = fakeAgents(path.join(home, 'user-data'));
  const fake = fakeMachine(home);
  const store = new TrialStore(database);
  const folders = new Map([['p1', [folder]]]);
  const disabled = new Set();
  const notified = [];
  let tick = 0;
  let ids = 0;
  const root = path.join(home, 'agent-trials');
  const trials = new AgentTrials({
    store,
    db: database,
    agents,
    git,
    root,
    machine: fake.machine,
    foldersOf: (projectId) => folders.get(projectId) ?? [],
    isCliEnabled: (cli) => !disabled.has(cli),
    notify: (...args) => notified.push(args),
    now: () => {
      tick += 1;
      return new Date(Date.UTC(2026, 0, 1, 0, 0, tick)).toISOString();
    },
    newId: () => {
      ids += 1;
      return `id${ids}`;
    },
  });
  agents.trials = trials;
  const agent = agents.create({ name: 'Cart fixer', instructions: 'Version one.' });
  const draft = (more = {}) => ({ name: 'Total', request: 'Make the total two.', projectId: 'p1', folder, commit: 'HEAD', expectations: [{ kind: 'present', text: 'total = 2', file: 'src/cart.js' }], ...more });
  /** Until the run that was started is over. */
  const settled = async () => {
    while (trials.overview(agent.id).busyWith !== null) await new Promise((resolve) => setImmediate(resolve));
  };
  return { home, folder, folders, root, disabled, notified, trials, store, agents, agent, database, events, draft, settled, ...fake };
}

module.exports = { trialsWorld, fakeAgents, fakeMachine, ownHome, repository, commit, write, git, ended, claudeSaid, src };
