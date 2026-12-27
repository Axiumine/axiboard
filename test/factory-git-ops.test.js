// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-ops.ts: the git commands of the software factory, against real repositories in a temporary folder and against a
// scripted git for the failures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { makeRepo, sh, write, commit, pkg } = require('./helpers/factory-git-ops-world');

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
  assert.deepEqual(
    changes.sort((a, b) => a.path.localeCompare(b.path)),
    [
      { status: 'M', path: 'a.txt' },
      { status: 'R', path: 'renamed.txt', from: 'old name.txt' },
    ],
  );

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
  assert.ok(
    changes.some((change) => change.status === 'C' && change.path === 'copy.txt' && change.from === 'old name.txt'),
    JSON.stringify(changes),
  );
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
