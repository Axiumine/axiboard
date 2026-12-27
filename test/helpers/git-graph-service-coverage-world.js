// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What git-graph-service.coverage.test.js and git-graph-service-watching.coverage.test.js share.

const srcPaths = require('../../testing/paths');
const test = require('node:test');
const { mock } = require('node:test');
const EventEmitter = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const service = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));
// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const haveGit = !!GIT;
const skip = !haveGit && 'git not installed';

const realPlatform = process.platform;
const setPlatform = (value) => Object.defineProperty(process, 'platform', { value, configurable: true });

function makeFakeDb() {
  const rows = new Map();
  return {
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

function makeRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gg-cov-'));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

const rm = (dir) => fs.rmSync(dir, { recursive: true, force: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function setup(extra = {}) {
  const events = [];
  const infos = [];
  service.init({
    db: makeFakeDb(),
    log: { info: (...a) => infos.push(a), error() {} },
    send: (channel, ...args) => events.push({ channel, args }),
    git: realGit,
    repoWatchPollMs: 20,
    repoWatchDebounceMs: 10,
    ...extra,
  });
  return { events, infos };
}

test.afterEach(() => {
  service.stopAllRepoWatches();
  setPlatform(realPlatform);
  mock.restoreAll();
});

/** A fs.watch that gives the callback and the watcher back instead of watching. */
function fakeWatch() {
  const watcher = Object.assign(new EventEmitter(), {
    closed: 0,
    close() {
      this.closed += 1;
    },
  });
  const seen = { callback: null, args: null };
  mock.method(fs, 'watch', (dir, options, callback) => {
    seen.args = [dir, options];
    seen.callback = callback;
    return watcher;
  });
  return { watcher, seen };
}

module.exports = { service, realGit, skip, setPlatform, gitIn, makeRepo, rm, sleep, setup, fakeWatch };
