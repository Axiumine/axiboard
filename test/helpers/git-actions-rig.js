// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The throwaway repositories that test/git-actions*.test.js run git in.
const srcPaths = require('../../testing/paths');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const { spawnSync } = require('child_process');
const git = require(srcPaths.file('git'));
const actions = require(srcPaths.file('git-actions'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file)) || 'git';
const haveGit = spawnSync(GIT, ['--version'], { encoding: 'utf8' }).status === 0;

function run(actionId, dir, params, ctx) {
  return actions.ACTIONS[actionId].run(dir, params || {}, ctx || {});
}

// Same makeRepo() shape as test/git.test.js: a throwaway repo with one
// commit and a locally-scoped identity, independent of whatever global git
// config happens to be set in the environment running the test.
async function makeRepo(prefix = 'axiboard-gitactions-') {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  await git.run(['init', '-q', '-b', 'main'], repo);
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  await git.run(['add', 'README.md'], repo);
  await git.run(['commit', '-q', '-m', 'init'], repo);
  return repo;
}

/** A temp bare repo registered as "origin", with `main` already pushed — the fixture every
 * network-action test (fetch/push/pull/delete-remote-branch/push-tag) is run against. */
async function addBareOrigin(repo) {
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-origin-'));
  fs.rmSync(bare, { recursive: true, force: true });
  await git.run(['init', '-q', '--bare', '-b', 'main', bare], repo);
  await git.run(['remote', 'add', 'origin', bare], repo);
  await git.run(['push', '-q', 'origin', 'main'], repo);
  return bare;
}

function rmrf(...dirs) {
  for (const dir of dirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* already gone */
    }
  }
}

// --- Validator rejections never spawn a process ---------------------------
// Each of these is a pure shape violation (no git call could tell it apart
// from a well-formed value any faster than the regex already does), so the
// exec layer must never be touched. cp.execFile/cp.spawn are property
// lookups in git-actions.js (not destructured), so stubbing them here does
// intercept every call this module makes.

function stubExecLayer() {
  const originalExecFile = cp.execFile;
  const originalSpawn = cp.spawn;
  const calls = [];
  cp.execFile = () => {
    calls.push('execFile');
    throw new Error('execFile must not be called');
  };
  cp.spawn = () => {
    calls.push('spawn');
    throw new Error('spawn must not be called');
  };
  return {
    calls,
    restore: () => {
      cp.execFile = originalExecFile;
      cp.spawn = originalSpawn;
    },
  };
}

module.exports = { haveGit, run, makeRepo, addBareOrigin, rmrf, stubExecLayer };
