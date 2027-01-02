// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging, unstaging and discarding lines of a file of any encoding: git is given the file's own bytes, so none that
// was not picked changes. And what the editor of a change and a discard refuse.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { haveGit, makeRepo, rmrf } = require('./helpers/git-actions-rig');

const git = require(srcPaths.file('git'));
const model = require(srcPaths.file('public/git-diff-model'));

const skip = !haveGit && 'git not installed';
const made = [];
afterEach(() => rmrf(...made.splice(0)));

const latin = (text) => Buffer.from(text, 'latin1');
const NUMBERED = Array.from({ length: 20 }, (_, at) => `line ${at}`);
const textOf = (lines) => latin(`${lines.join('\n')}\n`);

async function repoWith(files) {
  const repo = fs.realpathSync(await makeRepo('axiboard-bytes-'));
  made.push(repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  await git.run(['config', 'core.autocrlf', 'false'], repo);
  await commit(repo, files, 'files');
  return repo;
}

async function commit(repo, files, message) {
  for (const [name, bytes] of Object.entries(files)) fs.writeFileSync(path.join(repo, name), bytes);
  await git.run(['add', '-A'], repo);
  await git.run(['commit', '-q', '--no-gpg-sign', '-m', message], repo);
}

const onDisk = (repo, name = 'f.txt') => fs.readFileSync(path.join(repo, name));
const inIndex = async (repo, name = 'f.txt') => Buffer.from(await git.runRaw(['show', `:${name}`], repo, { encoding: 'latin1' }), 'latin1');
const changed = (diff) => model.changedLineIndices(model.parseUnifiedDiff(diff));
const side = (repo, which = 'unstaged', name = 'f.txt') => git.sideDiff(repo, name, which);

/** Two lines with latin-1 bytes added far apart to the committed file. */
const ADDED = [...NUMBERED.slice(0, 2), 'caf\xe9 one', ...NUMBERED.slice(2, 16), 'caf\xe9 two', ...NUMBERED.slice(16)];

test('a line of a latin-1 file is staged and unstaged with its own bytes, and shown as UTF-8', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['caf\xe9 zero', ...NUMBERED]) });
  fs.writeFileSync(path.join(repo, 'f.txt'), textOf(['caf\xe9 zero', ...ADDED]));
  const first = await side(repo);
  assert.match(first.diff, /\+caf\uFFFD one/);
  await git.stageLines(repo, 'f.txt', 'unstaged', first.diffId, changed(first.diff).slice(0, 1));
  assert.deepEqual(await inIndex(repo), textOf(['caf\xe9 zero', ...ADDED.filter((line) => line !== 'caf\xe9 two')]));
  await git.stageFiles(repo, ['f.txt'], true);
  const staged = await side(repo, 'staged');
  await git.stageLines(repo, 'f.txt', 'staged', staged.diffId, changed(staged.diff).slice(0, 1));
  assert.deepEqual(await inIndex(repo), textOf(['caf\xe9 zero', ...ADDED.filter((line) => line !== 'caf\xe9 one')]));
  assert.deepEqual(onDisk(repo), textOf(['caf\xe9 zero', ...ADDED]));
});

test('discarding lines puts back the committed bytes and leaves every other one', { skip }, async () => {
  const committed = ['caf\xe9 zero', 'd\xe0 capo', ...NUMBERED];
  const repo = await repoWith({ 'f.txt': textOf(committed) });
  const edited = ['cafe zero', 'd\xe0 capo', ...NUMBERED.slice(0, 16), 'more \xef', ...NUMBERED.slice(16)];
  fs.writeFileSync(path.join(repo, 'f.txt'), textOf(edited));
  const diff = await side(repo);
  assert.deepEqual(await git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff).slice(0, 2)), { whole: false });
  assert.deepEqual(onDisk(repo), textOf(['caf\xe9 zero', ...edited.slice(1)]));
  // Every changed line of what is left: the file is as committed, through a patch like any other.
  const rest = await side(repo);
  await git.stageLines(repo, 'f.txt', 'discard', rest.diffId, changed(rest.diff));
  assert.deepEqual(onDisk(repo), textOf(committed));
  assert.equal(await git.run(['status', '--porcelain'], repo), '');
});

test('two files that show alike but differ in a byte have different diffs', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a']) });
  fs.writeFileSync(path.join(repo, 'f.txt'), textOf(['\xe9']));
  const first = await side(repo);
  fs.writeFileSync(path.join(repo, 'f.txt'), textOf(['\xe8']));
  const second = await side(repo);
  assert.equal(first.diff.replace(/index .*\n/, ''), second.diff.replace(/index .*\n/, ''));
  assert.notEqual(first.diffId, second.diffId);
  await assert.rejects(git.stageLines(repo, 'f.txt', 'discard', first.diffId, changed(first.diff)), { code: 'STALE' });
  assert.deepEqual(onDisk(repo), textOf(['\xe8']));
});

test('a diff is cut by its characters, as shown, and a cut one stages nothing', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a']) });
  fs.writeFileSync(path.join(repo, 'f.txt'), `${'\u00e8'.repeat(200 * 1024)}\n`);
  // Twice as many bytes as characters: by characters it is whole.
  assert.equal((await side(repo)).truncated, false);
  fs.writeFileSync(path.join(repo, 'f.txt'), `${'b'.repeat(300 * 1024)}\n`);
  const long = await side(repo);
  assert.equal(long.truncated, true);
  assert.match(long.diff, /diff truncated by Axiboard/);
});

test('lines discarded in a file whose line ends git converts keep them', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a', 'b', 'c']) });
  await git.run(['config', 'core.autocrlf', 'true'], repo);
  fs.writeFileSync(path.join(repo, 'f.txt'), 'a\r\nB\r\nc\r\n');
  const diff = await side(repo);
  await git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff));
  assert.equal(onDisk(repo).toString(), 'a\r\nb\r\nc\r\n');
});

test('lines discarded come back with the line ends and the last line end the staged copy has', { skip }, async () => {
  for (const [staged, edited] of [
    ['a\r\nb\r\n', 'a\r\nB\r\n'],
    ['a\nb\n', 'a\r\nB\r\n'],
    ['x\n', 'y'],
    ['x', 'y\n'],
    ['a\nb', 'A\nb'],
    ['a\nb\n', ''],
    ['a\nb\nc\n', 'a\nB\nc'],
  ]) {
    const repo = await repoWith({ 'f.txt': staged });
    fs.writeFileSync(path.join(repo, 'f.txt'), edited);
    const diff = await side(repo);
    await git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff));
    assert.equal(onDisk(repo).toString(), staged, `${JSON.stringify(edited)} back to ${JSON.stringify(staged)}`);
  }
});

test('a hunk discarded changes no other line end, though git would convert the whole file', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(NUMBERED) });
  await git.run(['config', 'core.autocrlf', 'input'], repo);
  const edited = NUMBERED.map((line, at) => (at === 1 || at === 17 ? line.toUpperCase() : line));
  fs.writeFileSync(path.join(repo, 'f.txt'), `${edited.join('\r\n')}\r\n`);
  const diff = await side(repo);
  await git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff).slice(0, 2));
  const back = edited.map((line, at) => (at === 1 ? NUMBERED[1] : line));
  assert.equal(onDisk(repo).toString(), `${back.join('\r\n')}\r\n`);
});

test('a line put back before one that was kept gets an end, as the file ends its lines', { skip }, async () => {
  for (const [staged, edited, left] of [
    ['x', 'y', 'x\ny'],
    ['a\r\nx', 'a\r\ny', 'a\r\nx\r\ny'],
  ]) {
    const repo = await repoWith({ 'f.txt': staged });
    fs.writeFileSync(path.join(repo, 'f.txt'), edited);
    const diff = await side(repo);
    // The removed line alone: the added one stays.
    await git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff).slice(0, 1));
    assert.equal(onDisk(repo).toString(), left);
  }
});

test('lines are not discarded from a file that holds other lines than its diff, as one a filter cleans', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a', 'b']), '.gitattributes': 'f.txt filter=strip\n' });
  await git.run(['config', 'filter.strip.clean', "sed '/^secret/d'"], repo);
  const edited = textOf(['secret', 'a', 'B']);
  fs.writeFileSync(path.join(repo, 'f.txt'), edited);
  const diff = await side(repo);
  // A discard of the whole file would lose the line the filter takes away: it is not advised.
  await assert.rejects(git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff)), (err) => /a filter of the repository \(“strip”\) changes this file/.test(err.message) && !/whole file/.test(err.message));
  assert.deepEqual(onDisk(repo), edited);
});

test('with no filter, a file that holds other lines than its diff is still left to a whole discard', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['$Id$', 'b']), '.gitattributes': 'f.txt ident\n' });
  const edited = textOf(['$Id: 1234 $', 'B']);
  fs.writeFileSync(path.join(repo, 'f.txt'), edited);
  const diff = await side(repo);
  await assert.rejects(git.stageLines(repo, 'f.txt', 'discard', diff.diffId, changed(diff.diff)), /Discard the whole file instead/);
  assert.deepEqual(onDisk(repo), edited);
});

test('a binary file with a text conversion is shown converted, and no line of that text is picked', { skip }, async () => {
  const repo = await repoWith({ 'f.bin': latin('one\0\n'), '.gitattributes': 'f.bin diff=words\n' });
  await git.run(['config', 'diff.words.textconv', "tr -d '\\000' <"], repo);
  fs.writeFileSync(path.join(repo, 'f.bin'), latin('two\0\n'));
  const diff = await side(repo, 'unstaged', 'f.bin');
  assert.match(diff.diff, /-one\n\+two/);
  for (const action of ['unstaged', 'discard']) {
    await assert.rejects(git.stageLines(repo, 'f.bin', action, diff.diffId, changed(diff.diff)), /as a whole file/);
  }
  assert.deepEqual(onDisk(repo, 'f.bin'), latin('two\0\n'));
});

test('a text conversion of the repository never becomes the patch', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a', ...NUMBERED]), '.gitattributes': 'f.txt diff=shout\n' });
  await git.run(['config', 'diff.shout.textconv', 'tr a-z A-Z <'], repo);
  fs.writeFileSync(path.join(repo, 'f.txt'), textOf(['a', 'new one', ...NUMBERED, 'new two']));
  const diff = await side(repo);
  assert.match(diff.diff, /\+new one/);
  await git.stageLines(repo, 'f.txt', 'unstaged', diff.diffId, changed(diff.diff).slice(0, 1));
  assert.deepEqual(await inIndex(repo), textOf(['a', 'new one', ...NUMBERED]));
});

test('a new file is discarded as a whole, and so is nothing without a picked line', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': textOf(['a']) });
  fs.writeFileSync(path.join(repo, 'new.txt'), 'x\ny\n');
  const fresh = await side(repo, 'unstaged', 'new.txt');
  await assert.rejects(git.stageLines(repo, 'new.txt', 'discard', fresh.diffId, changed(fresh.diff)), /only be discarded as a whole file/);
  assert.equal(onDisk(repo, 'new.txt').toString(), 'x\ny\n');
  fs.writeFileSync(path.join(repo, 'f.txt'), 'b\n');
  const diff = await side(repo);
  await assert.rejects(git.stageLines(repo, 'f.txt', 'discard', diff.diffId, []), /Pick the lines to discard first/);
});

test('the editor of a change refuses a file that is not UTF-8, and writes over none', { skip }, async () => {
  const repo = await repoWith({ 'f.txt': latin('caf\xe9\n'), 'g.txt': latin('plain\n') });
  fs.writeFileSync(path.join(repo, 'f.txt'), latin('caf\xe9!\n'));
  await assert.rejects(git.readEditableFile(repo, 'f.txt'), { code: 'NOT_UTF8', message: /not UTF-8 text/ });
  const read = await git.readEditableFile(repo, 'g.txt');
  // Written again by another program since it was read: saved over by force, its bytes would be marks.
  fs.writeFileSync(path.join(repo, 'g.txt'), latin('d\xe9j\xe0\n'));
  assert.equal((await git.saveEditedFile(repo, 'g.txt', 'mine\n', read.version)).code, 'CHANGED');
  await assert.rejects(git.saveEditedFile(repo, 'g.txt', 'mine\n'), { code: 'NOT_UTF8' });
  assert.deepEqual(onDisk(repo, 'g.txt'), latin('d\xe9j\xe0\n'));
});

/** A repository with another one in it as a submodule, `lib`. */
async function withSubmodule() {
  const inner = await repoWith({ 'lib.txt': 'one\n' });
  const repo = await repoWith({ 'f.txt': 'a\n' });
  await git.run(['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', inner, 'lib'], repo);
  await git.run(['commit', '-q', '--no-gpg-sign', '-m', 'lib'], repo);
  return repo;
}

test('a discard says that it does not change a submodule, and discards the rest', { skip }, async () => {
  const repo = await withSubmodule();
  fs.writeFileSync(path.join(repo, 'lib', 'lib.txt'), 'changed\n');
  await assert.rejects(git.discardFiles(repo, ['lib']), /does not change a submodule, and "lib" was left as it is/);
  fs.writeFileSync(path.join(repo, 'f.txt'), 'b\n');
  await assert.rejects(git.discardFiles(repo, null), /"lib" was left as it is/);
  assert.equal(onDisk(repo).toString(), 'a\n');
  assert.equal(onDisk(repo, path.join('lib', 'lib.txt')).toString(), 'changed\n');
});

test('new files in a submodule are left too, and a repository that is only untracked goes to the Trash', { skip }, async () => {
  const repo = await withSubmodule();
  fs.writeFileSync(path.join(repo, 'lib', 'draft.txt'), 'x\n');
  await assert.rejects(git.discardFiles(repo, ['lib']), /"lib" was left as it is/);
  fs.rmSync(path.join(repo, 'lib', 'draft.txt'));
  const nested = path.join(repo, 'nested');
  fs.mkdirSync(nested);
  await git.run(['init', '-q'], nested);
  fs.writeFileSync(path.join(nested, 'n.txt'), 'n\n');
  const trashed = [];
  const answer = await git.discardFiles(repo, ['nested'], { trash: (abs) => void trashed.push(path.relative(repo, abs)) });
  assert.deepEqual([answer.trashed, trashed], [1, ['nested']]);
});
