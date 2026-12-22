// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-ops.ts: the git commands of the software factory, against real repositories in a temporary folder and against a
// scripted git for the failures.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops.ts'));

const roots = [];
after(() => { for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true }); });

const GIT_ENV = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid',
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

test('head, isClean and push', async () => {
  const { repo, ops } = makeRepo();
  assert.equal(await ops.head(repo), sh(repo, 'rev-parse', 'HEAD').trim());
  assert.equal(await ops.isClean(repo), true);
  write(repo, 'b.txt', 'x');
  assert.equal(await ops.isClean(repo), false);
  assert.equal(await ops.remoteHead(repo, 'feature'), null);
  sh(repo, 'checkout', '-q', '-b', 'feature');
  commit(repo, 'second');
  await ops.push(repo, 'feature');
  assert.equal(await ops.remoteHead(repo, 'feature'), await ops.head(repo));
});

test('fetch brings refs of the remote', async () => {
  const { root, origin, repo, ops } = makeRepo();
  const other = path.join(root, 'other');
  sh(root, 'clone', '-q', origin, other);
  write(other, 'c.txt', 'c');
  commit(other, 'from other');
  sh(other, 'push', '-q', 'origin', 'main');
  await ops.fetch(repo, ['main']);
  assert.equal(sh(repo, 'rev-parse', 'origin/main').trim(), sh(other, 'rev-parse', 'HEAD').trim());
  await ops.fetch(repo, []);
});

test('addWorktree and removeWorktree, with and without the branch', async () => {
  const { root, repo, ops } = makeRepo();
  const wt = path.join(root, 'wt1');
  await ops.addWorktree({ repoDir: repo, path: wt, branch: 'job/1', startPoint: 'main' });
  assert.ok(fs.existsSync(path.join(wt, 'a.txt')));
  assert.deepEqual(await ops.removeWorktree(repo, wt, { deleteBranch: 'job/1' }), { branchError: null });
  assert.equal(sh(repo, 'branch', '--list', 'job/1').trim(), '');

  const wt2 = path.join(root, 'wt2');
  await ops.addWorktree({ repoDir: repo, path: wt2, branch: 'job/2', startPoint: 'main' });
  assert.deepEqual(await ops.removeWorktree(repo, wt2), { branchError: null });
  assert.equal(sh(repo, 'branch', '--list', 'job/2').trim() !== '', true);

  // the branch is gone already: the error is returned, not thrown
  const wt3 = path.join(root, 'wt3');
  await ops.addWorktree({ repoDir: repo, path: wt3, branch: 'job/3', startPoint: 'main' });
  const result = await ops.removeWorktree(repo, wt3, { deleteBranch: 'job/missing' });
  assert.match(String(result.branchError), /job\/missing/);

  await assert.rejects(ops.removeWorktree(repo, path.join(root, 'nothing')), /git worktree remove --force .* failed/);
});

test('changes, diff and commitMessages of a branch', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'job/x');
  write(repo, 'a.txt', 'one\ntwo\n');
  write(repo, 'new file.txt', 'n');
  fs.renameSync(path.join(repo, 'old name.txt'), path.join(repo, 'renamed.txt'));
  commit(repo, 'feat: first change\n\nBody of the first.');
  fs.rmSync(path.join(repo, 'new file.txt'));
  commit(repo, 'fix: second change');

  const changes = await ops.changes(repo, 'main');
  assert.deepEqual(changes.sort((a, b) => a.path.localeCompare(b.path)), [
    { status: 'M', path: 'a.txt' },
    { status: 'R', path: 'renamed.txt', from: 'old name.txt' },
  ]);

  const full = await ops.diff(repo, 'main', { maxBytes: 1_000_000 });
  assert.match(full, /\+two/);
  assert.doesNotMatch(full, /diff cut/);
  const cut = await ops.diff(repo, 'main', { maxBytes: 50 });
  assert.ok(cut.endsWith('\n[diff cut at 50 bytes]\n'));
  assert.ok(cut.length < full.length);

  assert.deepEqual(await ops.commitMessages(repo, 'main'), ['feat: first change\n\nBody of the first.', 'fix: second change']);
  assert.deepEqual(await ops.commitMessages(repo, 'HEAD'), []);
});

test('a copy is reported with its new path and the one it was copied from', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'job/copy');
  const original = fs.readFileSync(path.join(repo, 'old name.txt'), 'utf8');
  write(repo, 'old name.txt', `${original}an extra line\n`);
  write(repo, 'copy.txt', original);
  commit(repo, 'copy');
  sh(repo, 'config', 'diff.renames', 'copies');
  const changes = await ops.changes(repo, 'main');
  assert.ok(changes.some(change => change.status === 'C' && change.path === 'copy.txt' && change.from === 'old name.txt'), JSON.stringify(changes));
});

test('a file renamed into a protected folder is reported at both paths, and a new file under it as added', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'job/hook');
  fs.mkdirSync(path.join(repo, '.github', 'workflows'), { recursive: true });
  fs.renameSync(path.join(repo, 'old name.txt'), path.join(repo, '.github', 'workflows', 'ci.yml'));
  write(repo, '.claude/settings.json', '{}');
  commit(repo, 'move');
  const changes = (await ops.changes(repo, 'main')).sort((a, b) => a.path.localeCompare(b.path));
  assert.deepEqual(changes, [
    { status: 'A', path: '.claude/settings.json' },
    { status: 'R', path: '.github/workflows/ci.yml', from: 'old name.txt' },
  ]);
});

test('treeNames lists a folder of the base commit, not of the branch checked out; a missing folder has none', async () => {
  const { repo, ops } = makeRepo();
  write(repo, 'scripts/hooks.ts', 'x');
  write(repo, 'scripts/sub/deep.ts', 'x');
  write(repo, 'local.sh', 'x');
  commit(repo, 'files');
  sh(repo, 'checkout', '-q', '-b', 'job/drop');
  sh(repo, 'rm', '-q', '-r', 'scripts', 'local.sh');
  write(repo, 'scripts/new.ts', 'x');
  commit(repo, 'drop the protected files');
  assert.deepEqual((await ops.treeNames(repo, 'main', '')).sort(), ['a.txt', 'local.sh', 'old name.txt', 'scripts']);
  assert.deepEqual((await ops.treeNames(repo, 'main', 'scripts')).sort(), ['scripts/hooks.ts', 'scripts/sub']);
  assert.deepEqual(await ops.treeNames(repo, 'main', 'shared/src'), []);
  assert.deepEqual(await ops.treeNames(repo, 'HEAD', 'scripts'), ['scripts/new.ts']);
  await assert.rejects(ops.treeNames(repo, 'no-such-ref', ''), /git ls-tree --name-only -z no-such-ref failed/);
});

test('isAncestor answers by the exit code', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'job/y');
  write(repo, 'y.txt', 'y');
  commit(repo, 'y');
  assert.equal(await ops.isAncestor(repo, 'main', 'job/y'), true);
  assert.equal(await ops.isAncestor(repo, 'job/y', 'main'), false);
  await assert.rejects(ops.isAncestor(repo, 'nonexistent-ref', 'main'), /git merge-base --is-ancestor nonexistent-ref main failed \(\d+\)/);
});

test('merge succeeds, and on a conflict aborts and says what conflicted', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'side');
  write(repo, 'a.txt', 'side\n');
  commit(repo, 'side');
  sh(repo, 'checkout', '-q', 'main');
  write(repo, 'b.txt', 'main only\n');
  commit(repo, 'main b');
  assert.deepEqual(await ops.merge(repo, 'side'), { ok: true });

  sh(repo, 'checkout', '-q', '-b', 'other', 'HEAD~1');
  write(repo, 'a.txt', 'other\n');
  commit(repo, 'other');
  const result = await ops.merge(repo, 'side');
  assert.equal(result.ok, false);
  assert.match(result.conflict, /CONFLICT/);
  assert.equal(await ops.isClean(repo), true);
  assert.equal(fs.existsSync(path.join(repo, '.git', 'MERGE_HEAD')), false);
});

function pkg(extra) {
  return JSON.stringify({ name: 'p', scripts: { test: 'node t' }, dependencies: { a: '1' }, ...extra });
}

test('packageChanges compares dependencies and scripts of package.json', async () => {
  const { repo, ops } = makeRepo();
  sh(repo, 'checkout', '-q', '-b', 'job/p');

  // no package.json on either side
  assert.deepEqual(await ops.packageChanges(repo, 'main'), { dependencies: false, scripts: false, version: false, sharedRef: false });

  write(repo, 'package.json', pkg({}));
  commit(repo, 'add package');
  // missing at the base: no scripts change, dependencies differ from nothing
  assert.deepEqual(await ops.packageChanges(repo, 'main'), { dependencies: true, scripts: false, version: false, sharedRef: false });

  sh(repo, 'branch', 'base-pkg');
  write(repo, 'package.json', JSON.stringify({ scripts: { test: 'node t' }, name: 'renamed', dependencies: { a: '1' } }));
  commit(repo, 'rename only, order of keys');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: false, scripts: false, version: false, sharedRef: false });

  write(repo, 'package.json', pkg({ scripts: { test: 'true' } }));
  commit(repo, 'weaken');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: false, scripts: true, version: false, sharedRef: false });

  write(repo, 'package.json', pkg({ devDependencies: { b: '2' } }));
  commit(repo, 'dev dependency');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: true, scripts: false, version: false, sharedRef: false });

  // a package.json that is not an object, or not JSON, counts as missing
  write(repo, 'package.json', '[1]');
  commit(repo, 'array');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: true, scripts: false, version: false, sharedRef: false });
  write(repo, 'package.json', 'not json');
  commit(repo, 'garbage');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: true, scripts: false, version: false, sharedRef: false });
  // the version of the package: a release
  write(repo, 'package.json', pkg({ scripts: 'oops', version: '1.0.0' }));
  commit(repo, 'version');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: false, scripts: true, version: true, sharedRef: false });
  // a script map that is not an object counts as empty
  write(repo, 'package.json', pkg({ scripts: 'oops' }));
  commit(repo, 'scripts as string');
  assert.deepEqual(await ops.packageChanges(repo, 'base-pkg'), { dependencies: false, scripts: true, version: false, sharedRef: false });
});

test('packageChanges looks at every package.json the branch touched, not the root one only', async () => {
  const { repo, ops } = makeRepo();
  write(repo, 'package.json', pkg({}));
  write(repo, 'companion/package.json', pkg({ scripts: { test: 'jest', lint: 'eslint .' } }));
  write(repo, 'companion/desktop/package.json', pkg({}));
  commit(repo, 'a workspace');
  sh(repo, 'branch', 'base-ws');
  sh(repo, 'checkout', '-q', '-b', 'job/ws');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ws'), { dependencies: false, scripts: false, version: false, sharedRef: false });

  write(repo, 'companion/package.json', pkg({ scripts: { test: 'true', lint: 'true' } }));
  commit(repo, 'weaken the checks of companion');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ws'), { dependencies: false, scripts: true, version: false, sharedRef: false });

  sh(repo, 'reset', '-q', '--hard', 'base-ws');
  write(repo, 'companion/desktop/package.json', pkg({ overrides: { left: '9.9.9' } }));
  commit(repo, 'pin a version below the tree');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ws'), { dependencies: true, scripts: false, version: false, sharedRef: false });

  sh(repo, 'reset', '-q', '--hard', 'base-ws');
  write(repo, 'companion/package.json', pkg({ scripts: { test: 'jest', lint: 'eslint .' }, resolutions: { left: '1.0.0' } }));
  commit(repo, 'resolutions');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ws'), { dependencies: true, scripts: false, version: false, sharedRef: false });

  sh(repo, 'reset', '-q', '--hard', 'base-ws');
  write(repo, 'companion/package.json', pkg({ scripts: { test: 'jest', lint: 'eslint .' }, version: '2.0.0' }));
  commit(repo, 'a release of companion');
  assert.deepEqual(await ops.packageChanges(repo, 'base-ws'), { dependencies: false, scripts: false, version: true, sharedRef: false });
});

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
  assert.deepEqual(await ops.changes('/d', 'main'), [{ status: 'M', path: 'b.txt' }, { status: 'R', path: 'only', from: 'only' }]);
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
  assert.equal(calls.some(call => call.args[0] === 'branch'), false);
  // a branch delete that fails with no words still says something
  const quiet = createGitOps(async args => (args[0] === 'branch' ? { code: 1, stdout: '', stderr: '' } : { code: 0, stdout: '', stderr: '' }));
  assert.deepEqual(await quiet.removeWorktree('/r', '/w', { deleteBranch: 'b' }), { branchError: 'git branch -D b failed' });
  // an empty ls-remote answer is no head
  assert.equal(await quiet.remoteHead('/r', 'b'), null);
});

test('git is never asked to force a push', async () => {
  const seen = [];
  const ops = createGitOps(async (args) => { seen.push(args); return { code: 0, stdout: '', stderr: '' }; });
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
