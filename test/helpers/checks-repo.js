// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Throwaway git repositories for the tests of the checks: real git, none of the computer's own configuration.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'checks-home-'));
Object.assign(process.env, {
  HOME: home,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'),
  GIT_AUTHOR_NAME: 'Tester',
  GIT_AUTHOR_EMAIL: 'tester@example.invalid',
  GIT_COMMITTER_NAME: 'Tester',
  GIT_COMMITTER_EMAIL: 'tester@example.invalid',
});

const tempDir = (prefix = 'checks-') => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));

/** Writes files of a folder; a null content deletes. */
function write(root, files) {
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    if (content === null) fs.rmSync(file, { recursive: true, force: true });
    else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
  }
}

// eslint-disable-next-line sonarjs/no-os-command-from-path -- the Git and the shell of the computer, on throwaway folders
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function commit(root, message, files = {}) {
  write(root, files);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '--allow-empty', '-m', message);
}

/** A repository on main with `files` committed, then on a branch "work". */
function repository(files, root = tempDir()) {
  git(root, 'init', '-q', '-b', 'main');
  commit(root, 'base', files);
  git(root, 'checkout', '-q', '-b', 'work');
  return root;
}

module.exports = { tempDir, write, git, commit, repository };
