// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading a branch with real git in throwaway repositories (src/main/checks/branch-read.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { tempDir, write, git, commit, repository } = require('./helpers/checks-repo');

const { readBranch, readGit, NO_BASE } = require(paths.file('src/main/checks/branch-read.ts'));

const weak = (read) => read.report.weakened.map((one) => [one.file, one.kind]);
const statuses = (read) => read.changes.map((one) => `${one.status} ${one.path}`).sort();
const TEST = "const assert = require('node:assert');\nassert.ok(a);\nassert.ok(b);\n";

test('committed, uncommitted and untracked changes are all read, from the top of the repository', () => {
  const root = repository({ 'src/a.js': 'a\n', 'test/a.test.js': TEST, 'src/\u00e9.ts': 'x\n' });
  commit(root, 'work', { 'test/a.test.js': TEST.replace('assert.ok(b);\n', '') });
  write(root, { 'src/\u00e9.ts': '// @ts-ignore\ny\n', 'src/auth/nuovo \u00e8.ts': '// eslint-disable\n', 'notes.md': 'x\n' });
  const read = readBranch(path.join(root, 'src'));
  assert.equal(read.root, root);
  assert.deepEqual(statuses(read), ['A notes.md', 'A src/auth/nuovo è.ts', 'M src/é.ts', 'M test/a.test.js']);
  assert.deepEqual(weak(read), [
    ['src/é.ts', 'suppressions'],
    ['test/a.test.js', 'asserts'],
    ['src/auth/nuovo è.ts', 'suppressions'],
  ]);
  assert.deepEqual(read.report.testFiles, ['test/a.test.js']);
  assert.equal(read.report.base.ref, 'main');
  assert.equal(read.report.base.commit, git(root, 'rev-parse', 'main').slice(0, 8));
  assert.equal(read.report.isPartial, false);
  assert.ok(read.report.risks.some((one) => one.text.startsWith('A security-sensitive path')));
});

test('a renamed, a deleted and a made-executable file are told as such', () => {
  const root = repository({ 'test/a.test.js': TEST, 'test/b.test.js': TEST, 'run.sh': 'echo 1\n', 'link.js': 'x\n' });
  git(root, 'mv', 'test/a.test.js', 'lib.js');
  fs.rmSync(path.join(root, 'test/b.test.js'));
  // eslint-disable-next-line sonarjs/file-permissions -- git runs a hook, and tells a mode change, only of an executable file
  fs.chmodSync(path.join(root, 'run.sh'), 0o755);
  const read = readBranch(root);
  assert.deepEqual(
    read.changes.find((one) => one.status === 'R'),
    { status: 'R', path: 'lib.js', from: 'test/a.test.js' },
  );
  assert.deepEqual(read.report.removedTests.sort(), ['test/a.test.js', 'test/b.test.js']);
  assert.deepEqual(read.report.testFiles, []);
  assert.deepEqual(read.report.risks.find((one) => one.text.startsWith('The permissions')).files, ['run.sh']);
});

test('what package.json changed is told: dependencies, scripts and version, also when it is deleted or unreadable', () => {
  const pkg = (more) => JSON.stringify({ name: 'fernwood-shop', version: '1.0.0', scripts: { test: 'node --test' }, ...more });
  const root = repository({ 'package.json': pkg(), 'web/package.json': pkg(), 'api/package.json': pkg(), 'bad/package.json': 'not json' });
  write(root, { 'package.json': pkg({ version: '2.0.0', devDependencies: { x: '1' } }), 'web/package.json': null, 'api/package.json': pkg({ scripts: {} }), 'bad/package.json': '{', 'new/package.json': pkg() });
  const { report } = readBranch(root);
  const filesOf = (start) => report.risks.find((one) => one.text.startsWith(start))?.files;
  // A package the branch adds brings its scripts; its first version is no change of one.
  assert.deepEqual(filesOf('Dependencies'), ['package.json']);
  assert.deepEqual(filesOf('The version'), ['package.json', 'web/package.json']);
  assert.deepEqual(filesOf('The scripts'), ['api/package.json', 'web/package.json', 'new/package.json']);
});

test('a package.json the branch adds with dependencies is told, committed or not', () => {
  const root = repository({ 'a.txt': 'a' });
  write(root, { 'kept/package.json': '{"dependencies":{"x":"1"}}', 'loose/package.json': '{"devDependencies":{"y":"1"}}' });
  git(root, 'add', 'kept/package.json');
  const { report } = readBranch(root);
  assert.deepEqual(report.risks.find((one) => one.text.startsWith('Dependencies')).files.sort(), ['kept/package.json', 'loose/package.json']);
});

test('a renamed package.json is compared with what it was under its old name', () => {
  const root = repository({ 'a/package.json': '{\n"name": "x",\n"private": true,\n"version": "1.0.0"\n}\n' });
  fs.mkdirSync(path.join(root, 'b'));
  git(root, 'mv', 'a/package.json', 'b/package.json');
  write(root, { 'b/package.json': '{\n"name": "x",\n"private": true,\n"version": "1.1.0"\n}\n' });
  git(root, 'add', '-A');
  const { report } = readBranch(root);
  assert.deepEqual(report.risks.find((one) => one.text.startsWith('The version')).files, ['b/package.json']);
});

test('a package.json that became a link to nothing counts as changed', () => {
  const root = repository({ 'package.json': '{"version":"1.0.0"}' });
  write(root, { 'package.json': null });
  fs.symlinkSync('missing.json', path.join(root, 'package.json'));
  const { report } = readBranch(root);
  assert.deepEqual(report.risks.find((one) => one.text.startsWith('The version')).files, ['package.json']);
});

test('the base is the latest of the places the main branches say the work left them', () => {
  const root = repository({ 'a.txt': '1\n' });
  const first = git(root, 'rev-parse', 'HEAD').trim();
  git(root, 'update-ref', 'refs/remotes/origin/main', first);
  git(root, 'checkout', '-q', 'main');
  commit(root, 'local only', { 'b.txt': '1\n' });
  const second = git(root, 'rev-parse', 'HEAD').trim();
  git(root, 'checkout', '-q', '-b', 'feature');
  commit(root, 'work', { 'c.txt': '1\n' });
  assert.equal(readBranch(root).report.base.commit, second.slice(0, 8));
  assert.deepEqual(statuses(readBranch(root)), ['A c.txt']);
  // The remote main ahead of the local one wins over it, wherever it comes in the list.
  git(root, 'update-ref', 'refs/remotes/origin/main', second);
  git(root, 'branch', '-f', 'main', first);
  assert.equal(readBranch(root).report.base.ref, 'origin/main');
});

test('a session on main with no remote has nothing to be compared with, and a folder with no git says so', () => {
  const root = repository({ 'a.txt': '1\n' });
  git(root, 'checkout', '-q', 'main');
  assert.throws(() => readBranch(root), { message: NO_BASE });
  assert.throws(() => readBranch(tempDir()), { message: 'This session does not work in a git repository.' });
});

test('an external diff, a textconv and prefixes of the repository configuration change nothing of what is read', () => {
  const root = repository({ 'test/a.test.js': TEST, '.gitattributes': '*.js diff=odd\n' });
  const marker = path.join(tempDir(), 'ran');
  for (const [key, value] of [
    ['diff.external', `touch ${marker}`],
    ['diff.odd.textconv', `touch ${marker}`],
    ['diff.srcPrefix', 'before-the-change/'],
    ['diff.dstPrefix', 'after-the-change/'],
  ])
    git(root, 'config', key, value);
  write(root, { 'test/a.test.js': TEST.replace('assert.ok(b);\n', '') });
  assert.deepEqual(weak(readBranch(root)), [['test/a.test.js', 'asserts']]);
  assert.equal(fs.existsSync(marker), false);
});

test('a test whose name has a quote in it is still checked', () => {
  const root = repository({ 'test/say "hi".test.js': TEST });
  write(root, { 'test/say "hi".test.js': '\n' });
  assert.deepEqual(weak(readBranch(root)), [['test/say "hi".test.js', 'asserts']]);
});

test('new files too large to read make the report partial; a link and a nested repository are not read', () => {
  const root = repository({ 'a.txt': '1\n' });
  write(root, { 'big.js': `// eslint-disable\n${'x'.repeat(600 * 1024)}` });
  const nested = path.join(root, 'nested');
  fs.mkdirSync(nested);
  repository({ 'n.js': '// eslint-disable\n' }, nested);
  fs.symlinkSync('/nowhere/at/all', path.join(root, 'broken.js'));
  const read = readBranch(root);
  assert.equal(read.report.isPartial, true);
  assert.deepEqual(weak(read), []);
});

test('more new or changed files than are read make the report partial', () => {
  const many = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [`src/f${i}.js`, 'x\n']));
  const untracked = repository({ 'a.txt': '1\n' });
  write(untracked, many);
  assert.equal(readBranch(untracked).report.isPartial, true);
  const tracked = repository(many);
  git(tracked, 'checkout', '-q', 'main');
  git(tracked, 'checkout', '-q', '-b', 'more');
  write(tracked, Object.fromEntries(Object.keys(many).map((name) => [name, 'y\n'])));
  assert.equal(readBranch(tracked).report.isPartial, true);
});

/** Real git, except for what `answer` decides to say. */
const faked = (answer) => (args, cwd) => answer(args) ?? readGit(args, cwd);

test('a patch git cannot give makes the report partial', () => {
  const root = repository({ 'src/a.js': '1\n' });
  write(root, { 'src/a.js': '// eslint-disable\n' });
  const read = readBranch(
    root,
    faked((args) => {
      if (args.includes('-U0')) throw new Error('too much output');
      return undefined;
    }),
  );
  assert.equal(read.report.isPartial, true);
  assert.deepEqual(weak(read), []);
});

test('a copy is told with where it came from, and a new file gone since it was listed has no lines', () => {
  const root = repository({ 'a.js': '1\n' });
  const answer = (args) => {
    if (args.includes('--raw')) return ':100644 100644 1111111 2222222 C90\0a.js\0b.js\0';
    if (args[0] === 'ls-files') return 'gone.js\0';
    if (args.includes('-U0')) return '';
    return undefined;
  };
  const read = readBranch(root, faked(answer));
  assert.deepEqual(read.changes, [
    { status: 'C', path: 'b.js', from: 'a.js' },
    { status: 'A', path: 'gone.js' },
  ]);
  assert.equal(read.report.isPartial, false);
});

test('a detached head is still compared with main', () => {
  const root = repository({ 'a.txt': '1\n' });
  commit(root, 'work', { 'b.txt': '1\n' });
  git(root, 'checkout', '-q', '--detach');
  const unnamed = faked((args) => {
    if (args[1] === '--abbrev-ref') throw new Error('no name');
    return undefined;
  });
  assert.equal(readBranch(root).report.base.ref, 'main');
  assert.equal(readBranch(root, unnamed).report.base.ref, 'main');
});
