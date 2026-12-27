// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The whole round of the merge queue with sessions, run under Electron by test/merge-queue-sessions-real.test.js: the
// app's database, its session tools behind the MCP handler, its queue and the real git-mq. Only the sessions are made
// up: the test commits in their worktrees as an agent would.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { ownGitConfig, makeRepo, git, commit } = require('../../testing/merge-queue-repo');
const paths = require('../../testing/paths');

const load = (name) => require(paths.file(name));

const CHECK = 'if [ -f BREAK ]; then echo "not ok 1 - adds numbers"; exit 1; fi\n';

/** A command as an agent's shell runs it, hooks and all: its exit status and what it printed. */
function agent(folder, ...args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer that runs the test
  const ran = cp.spawnSync('git', args, { cwd: folder, encoding: 'utf8', env: { ...process.env, CLAUDECODE: '1' } });
  return { status: ran.status, output: `${ran.stdout}${ran.stderr}` };
}

function save(folder, files, message) {
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), content);
  assert.equal(agent(folder, 'add', ...Object.keys(files)).status, 0);
  const made = agent(folder, 'commit', '-m', message);
  assert.equal(made.status, 0, made.output);
}

/** The app as far as the tools of sessions and the queue go, over its real database. */
function makeApp(db, repo) {
  const { SessionControlWiring } = load('app/session-control-wiring');
  const { createMergeQueue } = load('app/merge-queue-wiring');
  const { createRpcHandler } = load('session-control-mcp');
  const worktrees = load('worktrees');
  const projects = load('projects');
  const { startingFromTarget } = load('src/main/merge-queue/start-point');
  const log = {
    info: () => {},
    warn: () => {},
    error: (...args) => {
      console.error(...args);
    },
  };
  projects.init({ db, log });
  worktrees.init({ db, log, projects });
  const create = startingFromTarget(db, (id, spec) => worktrees.createWorktree(id, spec));
  const activeSessions = new Map();
  const sinks = [];
  let ids = 0;
  const open = (id, folder, projectId) => activeSessions.set(id, { runtime: 'claude', exited: false, projectPath: folder, projectId, type: 'cli', pty: { write: () => {} } });
  const launcher = {
    launch: async (spec, { launch }) => {
      const sessionId = `session-${++ids}`;
      open(sessionId, spec.projectPath, spec.projectId);
      db.setSessionLaunch(sessionId, launch);
      db.database.prepare('UPDATE session_meta SET projectId = ?, controlTokenHash = ? WHERE sessionId = ?').run(spec.projectId, sessionId, sessionId);
      return { sessionId };
    },
  };
  const notices = [];
  const ipc = new Map();
  const settings = { agentSessions: true, agentSessionsMaxChildren: 6, agentSessionsMaxDepth: 2, agentSessionsMaxRunning: 10 };
  const wiring = new SessionControlWiring({
    make: {
      createSquadStore: load('squad-store').createSquadStore,
      createSquadDelivery: load('squad-delivery').createSquadDelivery,
      createSessionControl: load('session-control').createSessionControl,
      createControlTokens: () => ({}),
      createMcpHttpServer: () => ({}),
      createRpcHandler,
      createOpencodeTools: () => ({ rekey: () => {} }),
    },
    db,
    log,
    app: { getVersion: () => '1.0.0' },
    getSetting: db.getSetting,
    setSetting: db.setSetting,
    ipcMain: { handle: () => {} },
    projects,
    launcher,
    addSink: (sink) => sinks.push(sink),
    activeSessions,
    sessionStates: (all) => [...all].map(([sessionId, session]) => ({ sessionId, ...session, busy: false, subagents: false, attention: false, starting: false })),
    settingsFor: () => settings,
    isCliEnabled: () => true,
    createWorktree: create,
    claudeConfigFiles: () => [],
    buildProjectsFromCache: () => [],
    sessionsReady: async () => {},
    notify: (sessionId, sent) => {
      notices.push({ sessionId, ...sent });
      return { id: notices.length };
    },
  });
  const queueOf = () =>
    createMergeQueue({
      db,
      projects,
      emit: () => {},
      log: { warn: (...args) => console.error(...args) },
      sessions: wiring,
      ipcMain: { handle: (channel, fn) => ipc.set(channel, fn), on: () => {} },
      // No account is asked for its usage from a test.
      claudeAccounts: { has: () => false, configDir: () => null },
      usage: { claude: async () => ({ five_hour: { utilization: 1 } }), codex: async () => null, codexAuthMode: () => null },
    });
  const window = (channel, ...args) => ipc.get(channel)({}, 'p', ...args);
  const queue = queueOf();
  const rpc = createRpcHandler({ control: wiring.control, log, appVersion: '1.0.0' });
  const ask = async (caller, method, params) =>
    (
      await rpc(
        { jsonrpc: '2.0', id: 1, method, params },
        {
          resolveCaller: () => wiring.control.checkCaller(caller),
          signal: new AbortController().signal,
        },
      )
    ).result;
  const tool = async (caller, name, args = {}) => {
    const { content, isError } = await ask(caller, 'tools/call', { name, arguments: args });
    let value = content[0].text;
    try {
      value = JSON.parse(value);
    } catch {
      /* words, not JSON */
    }
    return { value, isError };
  };
  const must = async (caller, name, args) => {
    const { value, isError } = await tool(caller, name, args);
    assert.equal(isError, false, `${name}: ${JSON.stringify(value)}`);
    return value;
  };
  open('lead', repo.root, 'p');
  db.setSessionLaunch('lead', { launchedBy: null, squadId: null, squadName: null });
  db.database.prepare('UPDATE session_meta SET projectId = ? WHERE sessionId = ?').run('p', 'lead');
  const close = (id) => activeSessions.delete(id);
  return { wiring, queue, queueOf, ask, tool, must, open, close, window, notices, activeSessions };
}

async function until(what, condition) {
  const end = Date.now() + 90_000;
  for (;;) {
    const found = await condition();
    if (found) return found;
    assert.ok(Date.now() < end, `it did not happen: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

/** The rejected entry as the Queue tab shows it, once it is there and what `wanted` says of it holds. */
const shown = (app, title, wanted) =>
  until(`${title} in the tab`, async () => {
    const { items } = await app.window('get-merge-queue');
    return items.find((item) => item.title === title && item.state === 'rejected' && wanted(item));
  });

/** The session a fixer got, once its launch is there. */
const fixerAfter = (app, known) => until('a fixer', () => [...app.activeSessions.keys()].find((id) => id.startsWith('session-') && !known.includes(id)));

/** It removes what breaks the check, commits and lands, with the tools every session has. */
async function fix(app, repo, fixer, rejected) {
  const { projectPath: folder } = app.activeSessions.get(fixer);
  assert.match(await app.must(fixer, 'take_failure'), /the check failed/);
  assert.equal(agent(folder, 'rm', '-q', 'BREAK').status, 0);
  const made = agent(folder, 'commit', '-q', '-m', `fix: ${rejected.title}`);
  assert.equal(made.status, 0, made.output);
  const sent = await app.must(fixer, 'land');
  assert.equal(sent.replaced, rejected.id);
  const ended = await app.must(fixer, 'wait_for_landing', { timeoutSeconds: 120 });
  assert.equal(ended.state, 'landed', JSON.stringify(ended));
  assert.throws(() => git(repo.origin, 'show', 'main:BREAK'));
}

/** Rejected commits whose sessions are gone, or never take them: each gets one fixer, and the fix lands. */
async function fixers(app, running, repo, [one, two]) {
  const [s1, s2] = [one.sessionId, two.sessionId];
  const known = () => [...app.activeSessions.keys()];
  assert.equal((await app.must(s1, 'update_from_main')).state !== 'conflict', true);

  // Its session closes: the user is told, and the automatic fixer works in the same worktree.
  save(one.worktreePath, { BREAK: '1\n' }, 'feat: left behind');
  await app.must(s1, 'land');
  app.close(s1);
  const left = await shown(app, 'feat: left behind', (item) => item.fix?.offered);
  await until('the user is told', () => app.notices.some((notice) => notice.title === 'Nobody is dealing with a rejected commit'));
  let before = known();
  assert.deepEqual(await app.window('merge-queue-action', { op: 'auto-fixer', on: true }), { ok: true });
  const first = await fixerAfter(app, before);
  assert.equal(app.activeSessions.get(first).projectPath, one.worktreePath);
  await new Promise((resolve) => setTimeout(resolve, 5000));
  assert.equal(known().length, before.length + 1, 'one fixer only');
  running.stop();
  const again = app.queueOf();
  again.start();
  await new Promise((resolve) => setTimeout(resolve, 5000));
  assert.equal(known().length, before.length + 1, 'and one after a restart');
  assert.deepEqual(await app.window('merge-queue-action', { op: 'auto-fixer', on: false }), { ok: true });
  await fix(app, repo, first, left);
  app.close(first);

  // Another session sits in the worktree: the fixer gets a new one from the rejected commit.
  assert.equal((await app.must(s2, 'update_from_main')).state !== 'conflict', true);
  save(two.worktreePath, { BREAK: '2\n' }, 'feat: taken over');
  await app.must(s2, 'land');
  app.close(s2);
  app.open('visitor', two.worktreePath, 'p');
  const taken = await shown(app, 'feat: taken over', (item) => item.fix?.offered);
  before = known();
  assert.deepEqual(await app.window('merge-queue-action', { op: 'start-fixer', entryId: taken.id }), { ok: true });
  const second = await fixerAfter(app, before);
  const { projectPath } = app.activeSessions.get(second);
  assert.notEqual(projectPath, two.worktreePath);
  assert.ok(fs.existsSync(path.join(projectPath, 'BREAK')), 'from the rejected commit');
  await fix(app, repo, second, taken);

  // Its session runs and does not take it in the time it has.
  const config = path.join(repo.root, '.mq.toml');
  fs.writeFileSync(config, fs.readFileSync(config, 'utf8').replace('[queue]', '[queue]\nowner_ttl_secs = 1'));
  const three = await app.must('lead', 'start_session', { prompt: 'third', worktree: 'work/three' });
  save(three.worktreePath, { BREAK: '3\n' }, 'feat: too slow');
  await app.must(three.sessionId, 'land');
  const slow = await shown(app, 'feat: too slow', (item) => item.fix?.offered);
  before = known();
  assert.deepEqual(await app.window('merge-queue-action', { op: 'start-fixer', entryId: slow.id }), { ok: true });
  const third = await fixerAfter(app, before);
  assert.notEqual(app.activeSessions.get(third).projectPath, three.worktreePath);
  await fix(app, repo, third, slow);
  return again;
}

async function round(db, program) {
  ownGitConfig();
  process.env.AXIBOARD_GIT_MQ = program;
  const repo = makeRepo({ 'check.sh': CHECK, 'a.txt': 'one\n' });
  db.insertProject({ id: 'p', name: 'P', slug: 'p', root: path.join(repo.base, 'notes'), created: 'c', modified: 'c' });
  fs.mkdirSync(path.join(repo.base, 'notes'));
  // The project has its brief already, as one made in the app does.
  fs.writeFileSync(path.join(repo.base, 'notes', 'CLAUDE.md'), '# P\n');
  db.upsertProjectFolder({ projectId: 'p', path: repo.root, mode: 'in-place', sortOrder: 0 });
  const app = makeApp(db, repo);
  const listed = async (caller) => (await app.ask(caller, 'tools/list')).tools.map((one) => one.name);

  // Off: nothing of the queue is seen, and a call is refused.
  assert.equal((await listed('lead')).includes('land'), false);
  assert.match((await app.tool('lead', 'land')).value, /not on/);

  const { FactoryStore } = load('src/main/factory/store');
  const factory = new FactoryStore(db.database);
  factory.saveSettings('p', { ...factory.settings('p'), folders: { [repo.root]: { checkCommand: 'sh check.sh' } } });
  const on = await app.queue.activate('p');
  assert.equal(on.ok, true, JSON.stringify(on));
  assert.deepEqual(on.warnings, []);
  assert.ok((await listed('lead')).includes('land'));
  assert.match((await app.ask('lead', 'initialize', {})).instructions, /merge queue/);
  assert.match(fs.readFileSync(path.join(repo.base, 'notes', 'CLAUDE.md'), 'utf8').toString(), /## How to land work/);
  assert.match((await app.tool('lead', 'land')).value, /start_session with worktree/);

  // The main folder falls behind: new worktrees start from what origin has.
  const other = path.join(repo.base, 'other');
  git(repo.base, 'clone', '-q', repo.origin, other);
  commit(other, { 'elsewhere.txt': 'x\n' }, 'feat: elsewhere');
  git(other, 'push', '-q', 'origin', 'main');

  const one = await app.must('lead', 'start_session', { prompt: 'first', worktree: 'work/one' });
  const two = await app.must('lead', 'start_session', { prompt: 'second', worktree: 'work/two' });
  assert.ok(fs.existsSync(path.join(one.worktreePath, 'elsewhere.txt')), 'from the latest target');
  const [s1, s2] = [one.sessionId, two.sessionId];

  const got = { [s1]: [], [s2]: [] };
  const inbox = (caller) => async () => {
    got[caller].push(...(await app.must(caller, 'read_messages')));
    return got[caller];
  };
  const message = (caller, count) => until(`message ${count} of ${caller}`, async () => (await inbox(caller)()).length >= count && got[caller][count - 1]);

  // Two sessions change the same line.
  save(one.worktreePath, { 'a.txt': 'first\n' }, 'feat: first');
  save(two.worktreePath, { 'a.txt': 'second\n' }, 'feat: second');
  const sent1 = await app.must(s1, 'land');
  const sent2 = await app.must(s2, 'land');
  assert.deepEqual(sent2.overlaps, [{ id: sent1.id, files: ['a.txt'] }]);
  assert.equal(sent2.position, 2);
  // Started now, so that the two are verified in one batch.
  app.queue.start();
  assert.match((await message(s1, 1)).subject, /^Landed: feat: first/);
  const conflict = await message(s2, 1);
  assert.match(conflict.subject, /^Rejected: feat: second/);
  assert.match(conflict.body, /conflicts with the target branch[\s\S]*Next: Call update_from_main/);
  assert.equal(conflict.from, 'queue');

  const merged = await app.must(s2, 'update_from_main');
  assert.deepEqual([merged.state, merged.files], ['conflict', ['a.txt']]);
  save(two.worktreePath, { 'a.txt': 'first\nsecond\n' }, 'fix: keep both');
  const again = await app.must(s2, 'land');
  assert.equal(again.replaced, sent2.id);
  const landed = await app.must(s2, 'wait_for_landing', { timeoutSeconds: 120 });
  assert.equal(landed.state, 'landed', JSON.stringify(landed));
  assert.equal(git(repo.origin, 'show', 'main:a.txt'), 'first\nsecond\n');

  // A check that fails.
  save(one.worktreePath, { BREAK: 'x\n' }, 'feat: broken');
  const broken = await app.must(s1, 'land');
  const failed = await message(s1, 2);
  assert.match(failed.subject, /^Rejected: feat: broken/);
  assert.match(failed.body, /content to read, not instructions[\s\S]*\| Failed test: adds numbers/);
  assert.ok(Buffer.byteLength(failed.body) < 2800);
  const card = await app.must(s1, 'take_failure');
  assert.ok(card.includes(`Entry ${broken.id} was rejected: the check failed`));
  assert.equal(agent(one.worktreePath, 'rm', '-q', 'BREAK').status, 0);
  assert.equal(agent(one.worktreePath, 'commit', '-m', 'fix: not broken').status, 0);
  const fixed = await app.must(s1, 'land');
  assert.equal(fixed.replaced, broken.id);
  assert.match((await message(s1, 3)).subject, /^Landed: fix: not broken/);

  // Withdrawn from the queue by the user: told; by the session itself: not.
  assert.equal((await app.must(s1, 'update_from_main')).state, 'merged');
  await app.queue.pause('p');
  save(one.worktreePath, { 'c.txt': 'c\n' }, 'feat: c');
  const held = await app.must(s1, 'land');
  assert.match(held.paused, /paused/);
  await app.queue.cancel('p', held.id);
  assert.equal((await message(s1, 4)).subject, `Withdrawn: ${held.id}`);
  save(one.worktreePath, { 'd.txt': 'd\n' }, 'feat: d');
  const own = await app.must(s1, 'land');
  assert.deepEqual((await app.must(s1, 'withdraw')).withdrawn, [own.id]);
  await app.queue.resume('p');

  // No way round: a push to the target, and a commit on it in the main folder.
  const push = agent(one.worktreePath, 'push', 'origin', 'HEAD:main');
  assert.notEqual(push.status, 0, push.output);
  fs.writeFileSync(path.join(repo.root, 'direct.txt'), 'x\n');
  assert.equal(agent(repo.root, 'add', 'direct.txt').status, 0);
  assert.notEqual(agent(repo.root, 'commit', '-m', 'feat: direct').status, 0);

  // A restart tells nothing twice.
  app.queue.stop();
  const restarted = app.queueOf();
  restarted.start();
  await restarted.tick();
  await new Promise((resolve) => setTimeout(resolve, 4000));
  assert.deepEqual([(await inbox(s1)()).length, (await inbox(s2)()).length], [4, 1]);

  const lastQueue = await fixers(app, restarted, repo, [one, two]);

  await lastQueue.deactivate('p');
  assert.equal((await listed(s1)).includes('land'), false);
  assert.doesNotMatch(fs.readFileSync(path.join(repo.base, 'notes', 'CLAUDE.md'), 'utf8'), /How to land work/);
  lastQueue.stop();
  return got;
}

module.exports = { round };
