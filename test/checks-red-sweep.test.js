// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a proof of the red left when the app quit before its end (sweepRedProofs), and lending packages
// (src/main/checks/borrow.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { tempDir, write, git, repository } = require('./helpers/checks-repo');

const { sweepRedProofs } = require(paths.file('src/main/checks/red-proof.ts'));
const { runGit } = require(paths.file('src/main/factory/git-run.ts'));
const { borrowPackages, removeLinks, lender, CannotBorrow } = require(paths.file('src/main/checks/borrow.ts'));

test('the worktree of a process that ended is removed from disk and from git, without reaching what was lent', async () => {
  const root = repository({ 'a.txt': '1' });
  const tmp = tempDir();
  const dead = spawnSync(process.execPath, ['-e', '']).pid;
  const folder = path.join(tmp, `axiboard-red-${dead}-x`);
  git(root, 'worktree', 'add', '-q', '--detach', path.join(folder, 'tree'), 'HEAD');
  const lent = tempDir();
  write(lent, { 'kept.js': 'k' });
  write(folder, { 'tree/deep/file': 'x' });
  fs.symlinkSync(lent, path.join(folder, 'tree/deep/node_modules'));
  const alive = path.join(tmp, `axiboard-red-${process.pid}-y`);
  const another = path.join(tmp, 'axiboard-red-nothing');
  for (const one of [alive, another, path.join(tmp, 'unrelated'), path.join(tmp, `axiboard-red-${dead}-empty`)]) fs.mkdirSync(one);
  await sweepRedProofs(runGit, tmp);
  assert.deepEqual(fs.readdirSync(tmp).sort(), ['axiboard-red-nothing', path.basename(alive), 'unrelated'].sort());
  assert.equal(git(root, 'worktree', 'list').trim().split('\n').length, 1);
  assert.deepEqual(fs.readdirSync(lent), ['kept.js']);
});

test('a process that is alive but belongs to another user keeps its worktree', async () => {
  const tmp = tempDir();
  fs.mkdirSync(path.join(tmp, 'axiboard-red-1-other'));
  await sweepRedProofs(runGit, tmp);
  assert.deepEqual(fs.readdirSync(tmp), ['axiboard-red-1-other']);
});

test('with no folder given, the temporary folder of the computer is swept', async () => {
  await assert.doesNotReject(sweepRedProofs(runGit));
});

const isLink = (file) => fs.lstatSync(file).isSymbolicLink();

test('packages are linked for the folders of the files and those above, and removing the links keeps the originals', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'node_modules/dep/i.js': '1', 'web/node_modules/w/i.js': '1', 'web/app/venv/lib/python3/site-packages/a.pth': '/elsewhere\n', 'other/node_modules/o': '1', 'api/vendor': 'a file' });
  write(tree, { 'web/app/x': '', 'api/x': '' });
  const links = await borrowPackages(root, tree, ['web/app/a.test.js', 'api/b.test.js', 'absent/c.test.js']);
  assert.deepEqual(links.map((link) => path.relative(tree, link)).sort(), ['api/vendor', 'node_modules', 'web/app/venv', 'web/node_modules']);
  assert.ok(links.every(isLink));
  await removeLinks(links);
  assert.equal(fs.existsSync(path.join(tree, 'node_modules')), false);
  assert.equal(fs.readFileSync(path.join(root, 'node_modules/dep/i.js'), 'utf8'), '1');
});

test('a folder that has the packages already is left alone', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'node_modules/a': '1' });
  write(tree, { 'node_modules/own': '1' });
  assert.deepEqual(await borrowPackages(root, tree, []), []);
});

test('what an install points at the code of the checkout points into the worktree, the rest at the install', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'packages/ui/index.js': 'mine', 'packages/ui/node_modules/own/i.js': '1', 'node_modules/real/i.js': '1', 'node_modules/.pnpm/real@1/i.js': '1' });
  write(tree, { 'packages/ui/index.js': 'branch' });
  fs.mkdirSync(path.join(root, 'node_modules/@shop'), { recursive: true });
  fs.symlinkSync(path.join(root, 'packages/ui'), path.join(root, 'node_modules/@shop/ui'));
  fs.symlinkSync(path.join(root, 'node_modules/.pnpm/real@1'), path.join(root, 'node_modules/alias'));
  fs.symlinkSync('/nowhere/at/all', path.join(root, 'node_modules/broken'));
  const links = await borrowPackages(root, tree, []);
  assert.equal(fs.readFileSync(path.join(tree, 'node_modules/@shop/ui/index.js'), 'utf8'), 'branch');
  assert.equal(fs.readFileSync(path.join(tree, 'node_modules/real/i.js'), 'utf8'), '1');
  assert.equal(fs.realpathSync(path.join(tree, 'node_modules/alias')), path.join(root, 'node_modules/.pnpm/real@1'));
  assert.equal(fs.readFileSync(path.join(tree, 'packages/ui/node_modules/own/i.js'), 'utf8'), '1');
  assert.equal(isLink(path.join(tree, 'node_modules')), false);
  await removeLinks(links);
  assert.equal(fs.readFileSync(path.join(root, 'packages/ui/index.js'), 'utf8'), 'mine');
});

test('a link to the checkout itself is pointed at the worktree', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'node_modules/x': '1' });
  fs.symlinkSync(root, path.join(root, 'node_modules/self'));
  await borrowPackages(root, tree, []);
  assert.equal(fs.realpathSync(path.join(tree, 'node_modules/self')), tree);
});

test('Composer is copied, as its autoload finds the code from where its files are', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'vendor/composer/autoload.php': 'x' });
  assert.deepEqual(await borrowPackages(root, tree, []), []);
  assert.equal(isLink(path.join(tree, 'vendor')), false);
  assert.equal(fs.readFileSync(path.join(tree, 'vendor/composer/autoload.php'), 'utf8'), 'x');
});

test('an editable install of the checkout is refused, also from the environment the shell has active, and nothing stays', async () => {
  const root = tempDir();
  const tree = tempDir();
  const venv = tempDir();
  write(venv, { 'Lib/site-packages/shop.egg-link': `${root}\n` });
  write(root, { 'node_modules/a': '1', 'web/.venv/lib/python3/site-packages/shop.pth': `${root}/web\n` });
  write(tree, { 'web/x': '' });
  await assert.rejects(borrowPackages(root, tree, [], venv), CannotBorrow);
  await assert.rejects(borrowPackages(root, tree, ['web/a.py']), CannotBorrow);
  assert.equal(fs.existsSync(path.join(tree, 'node_modules')), false);
});

test('a Python environment inside the checkout that only points at itself is lent; one that cannot be read too', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { '.venv/lib/python3/site-packages/own.pth': `${root}/.venv/src\n` });
  fs.mkdirSync(path.join(root, '.venv/lib/python3/site-packages/folder.pth'));
  assert.equal((await borrowPackages(root, tree, [])).length, 1);
});

test('packages are lent once however often they are asked, and given back once lent', async () => {
  const root = tempDir();
  const tree = tempDir();
  write(root, { 'node_modules/a': '1' });
  const loan = lender(root, tree, []);
  await loan.giveBack();
  await loan.borrow();
  await loan.borrow();
  assert.ok(isLink(path.join(tree, 'node_modules')));
  await loan.giveBack();
  assert.equal(fs.existsSync(path.join(tree, 'node_modules')), false);
});

test('a loan that could not be made can still be given back', async () => {
  const root = tempDir();
  write(root, { '.venv/lib/python3/site-packages/shop.pth': `${root}\n` });
  const loan = lender(root, tempDir(), []);
  await assert.rejects(loan.borrow(), CannotBorrow);
  await loan.giveBack();
});
