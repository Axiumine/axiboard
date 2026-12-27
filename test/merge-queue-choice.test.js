// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which engine a queue runs on (src/main/merge-queue/engine-choice.ts, switching.ts, settings.ts), the hooks of the
// app's own engine (native/hooks.ts, guards.ts) with real git, and the check written for Windows (config-file.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { createRoutedEngine, defaultEngine } = require('../src/main/merge-queue/engine-choice');
const { activate, deactivate, sharing } = require('../src/main/merge-queue/switching');
const { readSettings, saveSettings } = require('../src/main/merge-queue/settings');
const { gateCommand } = require('../src/main/merge-queue/config-file');
const { createNativeEngine } = require('../src/main/merge-queue/native/native-engine');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const hook = (repo, name) => path.join(repo.root, '.git', 'hooks', name);

function deps(projects, extra = {}) {
  const calls = [];
  return { calls, store: memoryStore(), git: runGit, run: fakeProgram(calls), program: () => null, projects: () => projects, checkCommand: () => '', platform: 'linux', env: {}, ...extra };
}

test("Windows gets the app's engine, and every system when it is asked for", () => {
  assert.equal(defaultEngine('win32', {}), 'native');
  assert.equal(defaultEngine('darwin', {}), 'git-mq');
  assert.equal(defaultEngine('linux', { AXIBOARD_MERGE_QUEUE_ENGINE: 'native' }), 'native');
  assert.equal(defaultEngine('linux', { AXIBOARD_MERGE_QUEUE_ENGINE: 'other' }), 'git-mq');
  assert.ok(['git-mq', 'native'].includes(defaultEngine()));
});

test('the engine is chosen when the queue is turned on, kept until it is off, and shared', async () => {
  const repo = makeRepo(PACKAGE);
  const projects = [
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
  ];
  const forced = { AXIBOARD_MERGE_QUEUE_ENGINE: 'native' };
  const on = deps(projects, { env: forced });
  // git-mq is not needed for it.
  assert.equal((await activate(on, 'a')).ok, true);
  assert.equal(readSettings(on.store, 'a').engine, 'native');
  assert.deepEqual(on.calls, []);

  // The variable is gone: a queue that is on keeps its engine, and another project of the repository takes it.
  on.env = {};
  assert.equal((await activate(on, 'a', { landing: 'approve' })).ok, true);
  assert.equal(readSettings(on.store, 'a').engine, 'native');
  assert.equal((await activate(on, 'b')).ok, true);
  assert.equal(readSettings(on.store, 'b').engine, 'native');
  // A project that left the list keeps its id for a name, and settings with nothing written have no configuration.
  saveSettings(on.store, 'b', { ...readSettings(on.store, 'b'), written: null });
  let asked = 0;
  const leaving = { store: on.store, projects: () => (asked++ === 0 ? [] : projects) };
  assert.deepEqual(
    sharing(leaving, 'a', repo.root).map((other) => [other.name, other.config]),
    [['b', null]],
  );

  await deactivate(on, 'a');
  await deactivate(on, 'b');
  assert.match((await activate(on, 'b')).error, /not installed/);
  on.program = () => '/opt/git-mq';
  assert.equal((await activate(on, 'b')).ok, true);
  assert.equal(readSettings(on.store, 'b').engine, undefined);
  // git-mq stays git-mq, whatever is asked for now.
  on.env = forced;
  assert.equal((await activate(on, 'a')).ok, true);
  assert.equal(readSettings(on.store, 'a').engine, undefined);
});

test('every operation on a repository goes to the engine its queue was turned on with', async () => {
  const native = makeRepo();
  const other = makeRepo();
  const store = memoryStore();
  const settings = { enabled: true, landing: 'direct', strategy: 'merge', target: 'main', written: null };
  saveSettings(store, 'a', { ...settings, repository: native.root, engine: 'native' });
  saveSettings(store, 'b', { ...settings, repository: other.root });
  const asked = [];
  const operations = ['status', 'submit', 'claim', 'cancel', 'retry', 'sync', 'pause', 'resume', 'drain', 'failures', 'events'];
  const named = (name) =>
    Object.fromEntries(
      operations.map((operation) => [
        operation,
        async () => {
          asked.push([name, operation]);
        },
      ]),
    );
  const engines = { 'git-mq': named('git-mq'), native: { ...named('native'), watched: ['x'] } };
  const routed = createRoutedEngine({ engines, git: runGit, store, projects: () => [{ id: 'a' }, { id: 'b' }], platform: 'linux', env: {} });
  assert.deepEqual(routed.watched, ['x']);
  for (const operation of operations) await routed[operation](native.root, 'arg');
  assert.deepEqual(
    asked,
    operations.map((operation) => ['native', operation]),
  );
  asked.length = 0;
  await routed.status(worktree(other, 'w'));
  await routed.status(makeRepo().root);
  await routed.status(os.tmpdir());
  assert.deepEqual(
    asked.map((row) => row[0]),
    ['git-mq', 'git-mq', 'git-mq'],
  );
});

/** git in `folder` with the variables of an agent, or without any. */
function run(folder, args, env = {}) {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CLAUDE|CODEX|GROK|CURSOR|ANTIGRAVITY)/.test(name)));
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on
  return cp.spawnSync('git', args, { cwd: folder, env: { ...clean, ...env }, encoding: 'utf8' });
}

test('the hooks stop an agent on the target branch and a direct push, and let the queue through', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps([{ id: 'p', folders: [repo.root] }], { env: { AXIBOARD_MERGE_QUEUE_ENGINE: 'native' } });
  assert.deepEqual(await activate(on, 'p'), { ok: true, repository: repo.root, warnings: [] });
  const agent = { CLAUDECODE: '1' };
  const commitIn = (folder, env) => run(folder, ['commit', '--allow-empty', '-m', 'x'], env);

  const blocked = commitIn(repo.root, agent);
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /merge queue: agents do not commit on main/);
  assert.equal(commitIn(repo.root, { ...agent, AXIBOARD_ALLOW_ROOT_COMMIT: '1' }).status, 0);
  assert.equal(commitIn(repo.root).status, 0);
  const folder = worktree(repo, 'session');
  assert.equal(commitIn(folder, { CODEX_THREAD_ID: 't' }).status, 0);
  git(repo.root, 'checkout', '--quiet', '-b', 'side');
  assert.equal(commitIn(repo.root, agent).status, 0);

  const direct = run(folder, ['push', 'origin', 'HEAD:main']);
  assert.notEqual(direct.status, 0);
  assert.match(direct.stderr, /merge queue: a direct push to main is blocked/);
  assert.equal(run(folder, ['push', 'origin', 'HEAD:other']).status, 0);
  // The queue's own push goes, and its drain lands through the hooks.
  const engine = createNativeEngine();
  commit(folder, { 'b.txt': 'b\n' });
  fs.writeFileSync(path.join(repo.root, '.mq.toml'), '[[gates]]\nname = "g"\nrun = "node -e 0"\n');
  await engine.submit(folder, { owner: 'agent', session: 's' });
  assert.equal((await engine.drain(repo.root)).landed.length, 1);
});

test("the native hooks are taken back, and one of the user's is left", async () => {
  const forced = { AXIBOARD_MERGE_QUEUE_ENGINE: 'native' };
  const repo = makeRepo(PACKAGE);
  const on = deps([{ id: 'p', folders: [repo.root] }], { env: forced });
  await activate(on, 'p');
  assert.match(read(hook(repo, 'pre-push')), /# managed-by: axiboard merge queue/);
  assert.equal(read(path.join(repo.root, '.git', 'axiboard-queue', 'target')), 'main\n');
  // Turned on again over its own hooks, the branch they guard follows.
  await activate(on, 'p', { landing: 'integration' });
  assert.equal(read(path.join(repo.root, '.git', 'axiboard-queue', 'target')), 'merge-queue\n');
  await deactivate(on, 'p');
  assert.deepEqual([read(hook(repo, 'pre-push')), read(hook(repo, 'pre-commit'))], [null, null]);

  const mine = makeRepo(PACKAGE);
  fs.writeFileSync(hook(mine, 'pre-push'), '#!/bin/sh\n', { mode: 0o755 });
  const other = deps([{ id: 'p', folders: [mine.root] }], { env: forced });
  assert.match((await activate(other, 'p')).warnings.join(' '), /hooks of its own/);
  assert.equal(read(hook(mine, 'pre-commit')), null);
});

test('for Windows the check is written for its command processor', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mq-gate-')));
  const plain = gateCommand(dir, 'cargo test', 'win32');
  assert.match(plain, /^set "NO_COLOR=1" && set "FORCE_COLOR=0" && set "CARGO_BUILD_JOBS=4" && .* && cargo test$/);
  assert.ok(!plain.includes('export'));
  fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test: 'jest' } }));
  assert.ok(gateCommand(dir, 'npm test', 'win32').endsWith(' && (fc /b package-lock.json node_modules\\.merge-queue-lock >nul 2>&1 || (npm ci && (if not exist node_modules mkdir node_modules)' + ' && copy /y package-lock.json node_modules\\.merge-queue-lock >nul)) && (npm test -- --maxWorkers=4)'));
  fs.rmSync(dir, { recursive: true });
});
