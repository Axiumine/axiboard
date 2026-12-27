// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file that may hold a secret never reaches the remote with the branch of a job: what the commits of a branch added (git-ops.ts, on a
// real repository) and what the gate step does with it (engine-build.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRig } = require('../testing/factory-engine-rig');

const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops.ts'));

const GIT_ENV = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
};

/** Real git, never throwing for a non-zero code. */
async function realGit(args, cwd) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the test runs the git on PATH, in a temporary repository
  const { status, stdout, stderr } = cp.spawnSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
  return { code: status ?? 1, stdout, stderr };
}

/** A repository with one commit on main, and what a test does in it. */
function makeRepo(t) {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-secrets-')));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const sh = async (...args) => {
    const { code, stderr } = await realGit(args, repo);
    assert.equal(code, 0, stderr);
  };
  const write = (file, content) => fs.writeFileSync(path.join(repo, file), content);
  const commit = async (message) => {
    await sh('add', '-A');
    await sh('commit', '-q', '-m', message);
  };
  return { repo, sh, write, commit, ops: createGitOps(realGit) };
}

test('a commit with a file that may hold a secret never leaves the computer: the builder takes it out, then the branch is sent', async () => {
  const h = createRig();
  h.enable();
  const added = [
    ['src/a.ts', 'config/.env', 'certs/site.pem', '.env.example'],
    ['src/a.ts', '.env.example'],
  ];
  let looks = 0;
  h.deps.gitOps.addedPaths = async () => added[Math.min(looks++, 1)];
  const { build } = h.deps.stages.impl;
  let sentBefore = null;
  h.deps.stages.impl.build = async (job, input) => {
    sentBefore = [h.names('push').length, h.names('createDraftPr').length, h.names('runGate').length];
    return build(job, input);
  };
  h.job({ stage: 'gate', round: 1, worktree: '/wt/job', branch: 'job/001-job' });
  await h.settle();
  assert.deepEqual(sentBefore, [0, 0, 0], 'nothing was checked or sent before the builder had it back');
  const told = h.deps.files.read(h.P, '001-job', 'round-1/checks.md');
  assert.match(told, /config\/\.env: a file with this name may hold a secret/);
  assert.match(told, /certs\/site\.pem: a file with this name may hold a secret/);
  assert.ok(!told.includes('.env.example') && !told.includes('src/a.ts'));
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.round], ['pr-ready', 2]);
  assert.ok(h.names('push').length > 0);
  h.cleanup();
});

test('addedPaths: every path a commit of the branch added, also when a later one took it away, and nothing the base branch brought', async (t) => {
  const { repo, sh, write, commit, ops } = makeRepo(t);
  await sh('init', '-q', '-b', 'main');
  write('a.txt', 'one\n');
  await commit('chore: start');
  await sh('checkout', '-q', '-b', 'job/x');
  write('.env', 'KEY=1');
  write('plain.txt', 'p');
  await commit('feat: with a secret');
  fs.rmSync(path.join(repo, '.env'));
  write('a.txt', 'job\n');
  await commit('fix: without it');
  await sh('checkout', '-q', 'main');
  write('base.pem', 'b');
  write('a.txt', 'base\n');
  await commit('chore: base');
  await sh('checkout', '-q', 'job/x');
  assert.equal((await ops.merge(repo, 'main', { keep: true })).ok, false);
  write('a.txt', 'both\n');
  write('my.key', 'k');
  await commit('chore: merge');
  fs.renameSync(path.join(repo, 'plain.txt'), path.join(repo, 'deploy.key'));
  await commit('chore: rename');
  assert.deepEqual((await ops.addedPaths(repo, 'main')).sort(), ['.env', 'deploy.key', 'my.key', 'plain.txt']);
  assert.deepEqual(await ops.addedPaths(repo, 'HEAD'), []);
});
