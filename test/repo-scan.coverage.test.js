// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/repo-scan.ts that test/repo-scan.test.js leaves out: a .gitmodules that names no submodule, a submodule
// inside a folder that looks like a virtual environment, and the folders a walk skips.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { findRepositories, SKIP_DIRS } = require(srcPaths.file('repo-scan'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = GIT ? false : 'git is not installed';

const git = (cwd, ...args) => execFileSync(GIT, ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'protocol.file.allow=always', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });

function tmp(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-scan-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function repo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, 'commit', '-qm', 'start', '--allow-empty');
  return dir;
}

test('a .gitmodules that names no submodule leaves the walk as it was', { skip }, async (t) => {
  const base = tmp(t);
  const root = repo(path.join(base, 'app'));
  fs.writeFileSync(path.join(root, '.gitmodules'), '');
  repo(path.join(root, 'tools', 'inner'));
  const result = await findRepositories(root);
  assert.deepEqual(
    result.repos.map((r) => [r.rel, r.kind]),
    [['tools/inner', 'clone']],
  );
});

test('a submodule inside a folder that looks like a virtual environment is still found, and the other folders of it are not searched', { skip }, async (t) => {
  const base = tmp(t);
  const inner = repo(path.join(base, 'inner-source'));
  const root = repo(path.join(base, 'app'));
  git(root, 'submodule', 'add', '-q', inner, 'env/mod');
  git(root, 'commit', '-qm', 'module');
  fs.writeFileSync(path.join(root, 'env', 'pyvenv.cfg'), 'home = /usr/bin\n');
  repo(path.join(root, 'env', 'other'));
  fs.mkdirSync(path.join(root, 'cache'));
  fs.writeFileSync(path.join(root, 'cache', 'CACHEDIR.TAG'), 'Signature: 8a477f597d28d172789f06886806bc55\n');
  repo(path.join(root, 'cache', 'clone'));
  const result = await findRepositories(root);
  assert.deepEqual(
    result.repos.map((r) => [r.rel, r.kind]),
    [['env/mod', 'submodule']],
  );
  assert.equal(SKIP_DIRS.has('node_modules'), true);
});

test('a .git file without a gitdir line is no checkout, and a common dir that is gone is kept as written', async (t) => {
  const base = tmp(t);
  const root = path.join(base, 'app');
  fs.mkdirSync(path.join(root, 'broken'), { recursive: true });
  fs.writeFileSync(path.join(root, 'broken', '.git'), 'not a pointer\n');
  fs.mkdirSync(path.join(root, 'linked'), { recursive: true });
  fs.writeFileSync(path.join(root, 'linked', '.git'), 'gitdir: ../../store/linked\n');
  fs.mkdirSync(path.join(base, 'store', 'linked'), { recursive: true });
  fs.writeFileSync(path.join(base, 'store', 'linked', 'HEAD'), 'ref: refs/heads/main\n');
  fs.writeFileSync(path.join(base, 'store', 'linked', 'commondir'), '../missing\n');
  const result = await findRepositories(root);
  assert.deepEqual(
    result.repos.map((r) => [r.rel, r.kind]),
    [['linked', 'checkout']],
  );
});

test('a .git file names its folder on the line of "gitdir:" or after blanks; a blank name leaves a .hg beside it to say', async (t) => {
  const base = tmp(t);
  const root = path.join(base, 'app');
  const checkout = (name, pointer) => {
    fs.mkdirSync(path.join(root, name, '.hg'), { recursive: true });
    fs.writeFileSync(path.join(root, name, '.git'), pointer);
  };
  fs.mkdirSync(path.join(base, 'store'), { recursive: true });
  fs.writeFileSync(path.join(base, 'store', 'HEAD'), 'ref: refs/heads/main\n');
  checkout('below', 'gitdir:\n  ../../store  \nmore\n');
  checkout('blank', 'gitdir: \n');
  checkout('unended', 'gitdir: ../../store');
  // Nothing at all after the mark is no pointer, and nothing else is looked for.
  checkout('nothing', 'gitdir:\n');
  const result = await findRepositories(root);
  assert.deepEqual(
    result.repos.map((r) => [r.rel, r.kind]),
    [
      ['below', 'checkout'],
      ['blank', 'clone'],
      ['unended', 'checkout'],
    ],
  );
});
