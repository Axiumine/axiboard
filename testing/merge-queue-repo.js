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
  fs.writeFileSync(file, '[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n');
  process.env.GIT_CONFIG_GLOBAL = file;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  return dir;
}

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the git of the computer the tests run on
const git = (cwd, ...args) => cp.execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** `files` are committed on main and pushed. */
function makeRepo(files = { 'a.txt': 'one\n' }) {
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

function commit(cwd, files, message = 'work') {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true });
    fs.writeFileSync(path.join(cwd, name), content);
  }
  git(cwd, 'add', '--all');
  // The hooks a test installed are the program's: they would run it.
  git(cwd, '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '-m', message);
}

function worktree(repo, name) {
  const folder = path.join(repo.base, name);
  git(repo.root, 'worktree', 'add', '--quiet', '-b', name, folder);
  return folder;
}

/** A settings table in memory. */
function memoryStore() {
  const rows = new Map();
  return {
    rows,
    getSetting: key => (rows.has(key) ? JSON.parse(rows.get(key)) : null),
    setSetting: (key, value) => { rows.set(key, JSON.stringify(value)); },
    deleteSetting: key => { rows.delete(key); },
  };
}

/** What `git-mq hook install` does: writes its two shims, or refuses when a hook of the user is there. */
const fakeProgram = (calls = []) => async (args, { cwd }) => {
  calls.push(args.join(' '));
  const hooks = path.join(cwd, '.git', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  for (const name of ['pre-commit', 'pre-push']) {
    fs.writeFileSync(path.join(hooks, name), `#!/bin/sh\n# managed-by: git-mq\nexec git-mq hook ${name} "$@"\n`, { mode: 0o755 });
  }
  return { stdout: '{}', stderr: '', code: 0 };
};

module.exports = { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram };
