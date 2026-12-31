// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Repositories for the merge queue's tests: a bare origin and a clone of it in a temporary folder, with a git
// configuration of their own, so nothing of the computer's (signing, a hooks folder) reaches them.
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function ownGitConfig() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mq-git-')));
  const file = path.join(dir, 'config');
  fs.writeFileSync(file, '[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[core]\n\texcludesFile = /dev/null\n');
  process.env.GIT_CONFIG_GLOBAL = file;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  return dir;
}

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on
const git = (/** @type {string} */ cwd, /** @type {string[]} */ ...args) => cp.execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** @typedef {Record<string, string>} Files each file's content, by its path */
/** @typedef {{ base: string, origin: string, root: string }} Repo */

/** `files` are committed on main and pushed. @returns {Repo} */
function makeRepo(/** @type {Files} */ files = { 'a.txt': 'one\n' }) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mq-repo-')));
  const origin = path.join(base, 'origin.git');
  const root = path.join(base, 'repo');
  git(base, 'init', '--quiet', '--bare', origin);
  git(base, 'clone', '--quiet', origin, root);
  commit(root, files, 'init');
  git(root, 'push', '--quiet', 'origin', 'main');
  git(root, 'remote', 'set-head', 'origin', 'main');
  return { base, origin, root };
}

function commit(/** @type {string} */ cwd, /** @type {Files} */ files, message = 'work') {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
    fs.writeFileSync(path.join(cwd, name), content);
  }
  git(cwd, 'add', '--all');
  // The hooks a test installed are the program's: they would run it.
  git(cwd, '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', message);
}

function worktree(/** @type {Repo} */ repo, /** @type {string} */ name) {
  const folder = path.join(repo.base, name);
  git(repo.root, 'worktree', 'add', '--quiet', '-b', name, folder);
  return folder;
}

/** What `rows` holds of a setting. @returns {unknown} */
const parsed = (/** @type {string | undefined} */ text) => (text === undefined ? null : JSON.parse(text));

/** A settings table in memory. */
function memoryStore() {
  /** @type {Map<string, string>} */
  const rows = new Map();
  return {
    rows,
    getSetting: (/** @type {string} */ key) => parsed(rows.get(key)),
    setSetting: (/** @type {string} */ key, /** @type {unknown} */ value) => {
      rows.set(key, JSON.stringify(value));
    },
    deleteSetting: (/** @type {string} */ key) => {
      rows.delete(key);
    },
  };
}

/** What `git-mq hook install` does: writes its two shims, or refuses when a hook of the user is there. */
const fakeProgram =
  (/** @type {string[]} */ calls = []) =>
  async (/** @type {string[]} */ args, /** @type {{ cwd: string }} */ { cwd }) => {
    calls.push(args.join(' '));
    const hooks = path.join(cwd, '.git', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    for (const name of ['pre-commit', 'pre-push']) {
      fs.writeFileSync(path.join(hooks, name), `#!/bin/sh\n# managed-by: git-mq\nexec git-mq hook ${name} "$@"\n`, { mode: 0o755 });
    }
    return { stdout: '{}', stderr: '', code: 0 };
  };

module.exports = { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram };
