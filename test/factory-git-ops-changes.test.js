// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of factory-git-ops.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { roots, sh, write, commit, createGitOps, realGit, makeRepo, pkg } = require('./helpers/factory-git-ops-world');

test('packageChanges counts the configuration of the tools that check the code, in any package.json', async () => {
  const { repo, ops } = makeRepo();
  write(repo, 'package.json', pkg({ jest: { testMatch: ['**/*.test.js'] } }));
  write(repo, 'companion/package.json', pkg({}));
  commit(repo, 'configured');
  sh(repo, 'branch', 'base-cfg');
  sh(repo, 'checkout', '-q', '-b', 'job/cfg');
  write(repo, 'package.json', pkg({ jest: { testMatch: [] } }));
  commit(repo, 'the root jest config matches nothing');
  assert.equal((await ops.packageChanges(repo, 'base-cfg')).scripts, true);

  sh(repo, 'reset', '-q', '--hard', 'base-cfg');
  write(repo, 'package.json', pkg({ jest: { testMatch: ['**/*.test.js'] } }));
  write(repo, 'companion/package.json', pkg({ eslintConfig: 'off', c8: { all: false } }));
  commit(repo, 'companion tools');
  assert.equal((await ops.packageChanges(repo, 'base-cfg')).scripts, true);

  sh(repo, 'reset', '-q', '--hard', 'base-cfg');
  write(repo, 'package.json', pkg({ jest: { testMatch: ['**/*.test.js'] }, description: 'only a text' }));
  commit(repo, 'a field that is neither');
  assert.equal((await ops.packageChanges(repo, 'base-cfg')).scripts, false);
});

test('packageChanges sees a package.json that moved: both its paths are read', async () => {
  const { repo, ops } = makeRepo();
  write(repo, 'tools/package.json', pkg({}));
  commit(repo, 'tools');
  sh(repo, 'branch', 'base-mv');
  sh(repo, 'checkout', '-q', '-b', 'job/mv');
  sh(repo, 'mv', 'tools/package.json', 'tools2.json');
  commit(repo, 'a package.json leaves');
  assert.equal((await ops.packageChanges(repo, 'base-mv')).dependencies, true);
});

test('a rename cut short in the output keeps the one path it has, and an empty output has no change', async () => {
  const ops = createGitOps(async (args) => ({ code: 0, stdout: args[0] === 'diff' ? 'M\0b.txt\0R100\0only\0' : '', stderr: '' }));
  assert.deepEqual(await ops.changes('/d', 'main'), [
    { status: 'M', path: 'b.txt' },
    { status: 'R', path: 'only', from: 'only' },
  ]);
  const none = createGitOps(async () => ({ code: 0, stdout: '', stderr: '' }));
  assert.deepEqual(await none.changes('/d', 'main'), []);
});

test('a failing git call throws with the command and its stderr', async () => {
  const calls = [];
  const ops = createGitOps(async (args, cwd) => {
    calls.push({ args, cwd });
    return { code: 128, stdout: '', stderr: 'fatal: nope\n' };
  });
  await assert.rejects(ops.head('/d'), (err) => err instanceof Error && err.message === 'git rev-parse HEAD failed (128): fatal: nope');
  await assert.rejects(ops.fetch('/r', ['main']), /git fetch origin main failed/);
  await assert.rejects(ops.push('/d', 'b'), /git push -u origin b failed/);
  await assert.rejects(ops.changes('/d', 'main'), /git diff --name-status -z --ignore-submodules=none main\.\.\.HEAD failed/);
  assert.deepEqual(calls[0], { args: ['rev-parse', 'HEAD'], cwd: '/d' });
  // a remove that fails stops before the branch delete
  await assert.rejects(ops.removeWorktree('/r', '/w', { deleteBranch: 'b' }), /worktree remove/);
  assert.equal(
    calls.some((call) => call.args[0] === 'branch'),
    false,
  );
  // a branch delete that fails with no words still says something
  const quiet = createGitOps(async (args) => (args[0] === 'branch' ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: '', stderr: '' }));
  assert.deepEqual(await quiet.removeWorktree('/r', '/w', { deleteBranch: 'b' }), { branchError: 'git branch -D b failed' });
  // an empty ls-remote answer is no head
  assert.equal(await quiet.remoteHead('/r', 'b'), null);
});

test('git is never asked to force a push', async () => {
  const seen = [];
  const ops = createGitOps(async (args) => {
    seen.push(args);
    return { code: 0, stdout: '', stderr: '' };
  });
  await ops.push('/d', 'job/1');
  assert.deepEqual(seen, [['push', '-u', 'origin', 'job/1']]);
});

test('packageChanges sees a change of the sharedRef field, in any package.json the branch touched', async () => {
  const { repo, ops } = makeRepo();
  write(repo, 'package.json', pkg({}));
  write(repo, 'companion/package.json', JSON.stringify({ name: 'c', sharedRef: 'a'.repeat(40) }));
  commit(repo, 'two packages');
  sh(repo, 'branch', 'base-ref');
  sh(repo, 'checkout', '-q', '-b', 'job/ref');
  assert.equal((await ops.packageChanges(repo, 'base-ref')).sharedRef, false);

  write(repo, 'companion/package.json', JSON.stringify({ name: 'c', sharedRef: 'b'.repeat(40) }));
  commit(repo, 'move the pin');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ref'), { dependencies: false, scripts: false, version: false, sharedRef: true });

  // the field added where there was none, and removed again
  sh(repo, 'reset', '-q', '--hard', 'base-ref');
  write(repo, 'package.json', pkg({ sharedRef: 'c'.repeat(40) }));
  commit(repo, 'a pin in the root');
  assert.equal((await ops.packageChanges(repo, 'base-ref')).sharedRef, true);
  sh(repo, 'reset', '-q', '--hard', 'base-ref');
  write(repo, 'companion/package.json', JSON.stringify({ name: 'c' }));
  commit(repo, 'no pin');
  assert.equal((await ops.packageChanges(repo, 'base-ref')).sharedRef, true);
});

/** The injected git with the file protocol allowed: a submodule of the tests lives in a folder of this computer. */
const fileGit = (args, cwd) => realGit(['-c', 'protocol.file.allow=always', ...args], cwd);
const shFile = (cwd, ...args) => sh(cwd, '-c', 'protocol.file.allow=always', ...args);

/** A repository on main with a submodule `lib` (itself a repository with two commits); the pieces come back. */
function makeRepoWithSubmodule() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-sub-')));
  roots.push(root);
  const lib = path.join(root, 'lib');
  fs.mkdirSync(lib);
  sh(lib, 'init', '-q', '-b', 'main');
  write(lib, 'lib.txt', 'one\n');
  commit(lib, 'lib one');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  sh(repo, 'init', '-q', '-b', 'main');
  write(repo, 'a.txt', 'a\n');
  commit(repo, 'first');
  shFile(repo, 'submodule', 'add', '-q', lib, 'vendor/lib');
  commit(repo, 'add the submodule');
  write(lib, 'lib.txt', 'two\n');
  commit(lib, 'lib two');
  return { root, lib, repo, ops: createGitOps(fileGit) };
}

test('submoduleChanges lists the submodules whose commit the branch moved, added or removed, and no file', async () => {
  const { lib, repo, ops } = makeRepoWithSubmodule();
  sh(repo, 'checkout', '-q', '-b', 'job/sub');
  write(repo, 'b.txt', 'b\n');
  commit(repo, 'only a file');
  assert.deepEqual(await ops.submoduleChanges(repo, 'main'), []);

  // the pointer moves to the second commit of lib
  shFile(path.join(repo, 'vendor/lib'), 'pull', '-q', 'origin', 'main');
  commit(repo, 'move the submodule');
  assert.deepEqual(await ops.submoduleChanges(repo, 'main'), ['vendor/lib']);
  assert.equal(sh(path.join(repo, 'vendor/lib'), 'rev-parse', 'HEAD').trim(), sh(lib, 'rev-parse', 'HEAD').trim());

  // a second submodule is added: only it is listed, the first one is where main has it
  sh(repo, 'checkout', '-q', '-b', 'job/two', 'main');
  shFile(repo, 'submodule', 'add', '-q', lib, 'vendor/other');
  sh(repo, 'add', '.gitmodules', 'vendor/other');
  sh(repo, 'commit', '-q', '-m', 'add another');
  assert.deepEqual(await ops.submoduleChanges(repo, 'main'), ['vendor/other']);

  // the submodule is removed
  sh(repo, 'checkout', '-q', '-b', 'job/rm', 'main');
  sh(repo, 'rm', '-q', '-f', 'vendor/lib');
  sh(repo, 'commit', '-q', '-m', 'drop it');
  assert.deepEqual(await ops.submoduleChanges(repo, 'main'), ['vendor/lib']);
});

test('initSubmodules checks the submodules out in a new worktree, which starts with their folders empty', async () => {
  const { root, repo, ops } = makeRepoWithSubmodule();
  const wt = path.join(root, 'wt');
  await ops.addWorktree({ repoDir: repo, path: wt, branch: 'job/1', startPoint: 'main' });
  assert.deepEqual(fs.readdirSync(path.join(wt, 'vendor/lib')), []);
  await ops.initSubmodules(wt);
  assert.equal(fs.readFileSync(path.join(wt, 'vendor/lib/lib.txt'), 'utf8'), 'one\n');
  // run again: nothing changes
  await ops.initSubmodules(wt);
  await assert.rejects(createGitOps(realGit).initSubmodules(path.join(root, 'no-such-worktree')));
});

test('a moved submodule is seen whatever the configuration says about hiding submodule changes', async () => {
  for (const hide of ['the configuration', 'the .gitmodules file']) {
    const { repo, ops } = makeRepoWithSubmodule();
    if (hide === 'the configuration') sh(repo, 'config', 'diff.ignoreSubmodules', 'all');
    else {
      sh(repo, 'config', '-f', '.gitmodules', 'submodule.vendor/lib.ignore', 'all');
      commit(repo, 'hide the submodule');
    }
    sh(repo, 'checkout', '-q', '-b', 'job/hidden');
    shFile(path.join(repo, 'vendor/lib'), 'pull', '-q', 'origin', 'main');
    // `git add` does not stage it either, with the submodule hidden: the pointer is written into the index
    const moved = sh(path.join(repo, 'vendor/lib'), 'rev-parse', 'HEAD').trim();
    sh(repo, 'update-index', '--cacheinfo', `160000,${moved},vendor/lib`);
    sh(repo, 'commit', '-q', '-m', 'move the submodule');
    assert.deepEqual(await ops.submoduleChanges(repo, 'main'), ['vendor/lib'], hide);
    assert.deepEqual(await ops.changes(repo, 'main'), [{ status: 'M', path: 'vendor/lib' }], hide);
    assert.match(await ops.diff(repo, 'main', { maxBytes: 100_000 }), /Subproject commit/, hide);
  }
});

test('the messages of the commits are the messages, with log.showSignature on and signed commits', { skip: !fs.existsSync('/usr/bin/ssh-keygen') && 'ssh-keygen is not here' }, async () => {
  const { root, repo, ops } = makeRepo();
  const key = path.join(root, 'key');
  cp.execFileSync('/usr/bin/ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'a@a', '-f', key]);
  const publicKey = fs.readFileSync(`${key}.pub`, 'utf8');
  fs.writeFileSync(path.join(root, 'signers'), `a@a ${publicKey}`);
  sh(repo, 'config', 'gpg.format', 'ssh');
  sh(repo, 'config', 'user.signingkey', `${key}.pub`);
  sh(repo, 'config', 'gpg.ssh.allowedSignersFile', path.join(root, 'signers'));
  sh(repo, 'config', 'commit.gpgsign', 'true');
  sh(repo, 'config', 'log.showSignature', 'true');
  sh(repo, 'checkout', '-q', '-b', 'job/signed');
  write(repo, 'a.txt', 'signed\n');
  commit(repo, 'feat(a): thing');
  assert.deepEqual(await ops.commitMessages(repo, 'main'), ['feat(a): thing']);
});
