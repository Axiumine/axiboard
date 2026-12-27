// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository and the service that test/git-graph-service*.test.js share.
const srcPaths = require('../../testing/paths');
const test = require('node:test');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file)) || 'git';
const haveGit = spawnSync(GIT, ['--version'], { encoding: 'utf8' }).status === 0;

// A minimal in-memory settings store — the same shape as db.js's
// getSetting/setSetting, no SQLite (db.js needs Electron's ABI to load, same
// reason test/projects.test.js fakes it too).
function makeFakeDb() {
  const rows = new Map();
  return {
    rows,
    getSetting: (key) => (rows.has(key) ? JSON.parse(JSON.stringify(rows.get(key))) : null),
    setSetting: (key, value) => {
      rows.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
}

function gitIn(repo, ...args) {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

/** A throwaway repository with one commit on main, identity set locally. */
function makeRepo(prefix = 'axiboard-gg-') {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function setupService(extra = {}) {
  const db = makeFakeDb();
  const events = [];
  service.init({
    db,
    log: { info() {}, error() {} },
    send: (channel, ...args) => events.push({ channel, args }),
    git: realGit,
    actionTimeoutMs: 80,
    networkActionTimeoutMs: 150,
    repoWatchPollMs: 30,
    repoWatchDebounceMs: 20,
    ...extra,
  });
  return { db, events };
}

test.afterEach(() => {
  service.stopAllRepoWatches();
});

module.exports = { haveGit, makeFakeDb, gitIn, makeRepo, rm, setupService };
