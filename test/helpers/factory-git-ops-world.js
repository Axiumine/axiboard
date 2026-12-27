// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What factory-git-ops.test.js and factory-git-ops-changes.test.js share.

const srcPaths = require('../../testing/paths');
const { after } = require('node:test');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops.ts'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

const GIT_ENV = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
  GIT_TERMINAL_PROMPT: '0',
};

/** The injected git: real git, never throwing for a non-zero code. */
function realGit(args, cwd) {
  return new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
    cp.execFile('git', args, { cwd, env: GIT_ENV, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      const code = typeof err?.code === 'number' ? err.code : Number(Boolean(err));
      resolve({ code, stdout, stderr });
    });
  });
}

function sh(cwd, ...args) {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
  return cp.execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8' });
}

function write(dir, file, content) {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), content);
}

function commit(dir, message) {
  sh(dir, 'add', '-A');
  sh(dir, 'commit', '-q', '-m', message);
}

/** A repository with a bare origin and one commit on main; the pieces come back. */
function makeRepo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-ops-')));
  roots.push(root);
  const origin = path.join(root, 'origin.git');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  sh(root, 'init', '-q', '--bare', '-b', 'main', origin);
  sh(repo, 'init', '-q', '-b', 'main');
  sh(repo, 'remote', 'add', 'origin', origin);
  write(repo, 'a.txt', 'one\n');
  write(repo, 'old name.txt', 'some long enough content for rename detection\nline 2\nline 3\n');
  commit(repo, 'first');
  sh(repo, 'push', '-q', '-u', 'origin', 'main');
  return { root, origin, repo, ops: createGitOps(realGit) };
}

function pkg(extra) {
  return JSON.stringify({ name: 'p', scripts: { test: 'node t' }, dependencies: { a: '1' }, ...extra });
}

module.exports = { createGitOps, roots, realGit, sh, write, commit, makeRepo, pkg };
