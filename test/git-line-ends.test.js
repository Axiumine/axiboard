// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Staging, unstaging and discarding picked lines where a file has no line end at its end: what git is left with is what
// one gets by taking exactly the picked lines, never two of them glued into one. Each case runs in real git.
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

async function newRepo() {
  const repo = fs.realpathSync(await makeRepo('axiboard-line-ends-'));
  made.push(repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  await git.run(['config', 'core.autocrlf', 'false'], repo);
  return repo;
}

const write = (repo, text) => fs.writeFileSync(path.join(repo, 'f.txt'), text);
const onDisk = (repo) => fs.readFileSync(path.join(repo, 'f.txt'), 'utf8');
const inIndex = (repo) => git.runRaw(['show', ':f.txt'], repo);
const add = (repo) => git.run(['add', 'f.txt'], repo);

/** Each text with a line end at its end and without one. */
const bothWays = (text, end) => [text, `${text}${end}`];

function pairs(before, after, end = '\n') {
  return bothWays(before, end).flatMap((old) => bothWays(after, end).map((now) => [old, now]));
}

// Every file is short enough to be one hunk that holds it all.
const CASES = [
  // A file of one line.
  ...pairs('a', 'b'),
  // The last line changed, and another added after it.
  ...pairs('a\nb\nlast', 'a\nb\nlast changed\nmore'),
  // Lines added after the last one.
  ...pairs('a\nlast', 'a\nlast\nx\ny'),
  ...pairs('a\r\nb\r\nlast', 'a\r\nb\r\nlast changed\r\nmore', '\r\n'),
  // A file that was empty, and one emptied.
  ...bothWays('a\nb', '\n').map((now) => ['', now]),
  ...bothWays('a\nb', '\n').map((old) => [old, '']),
];

/** What follows a line: an LF (a CR before it is in its text), and for one that had none nothing, or the file's end. */
function endOf({ open }, { last, end }) {
  if (!open) return '\n';
  return last ? '' : end;
}

/** The file one gets from the diff's one hunk by keeping the lines `keeps` says: only its last line may lack an end. */
function taking(diff, keeps) {
  const [hunk] = model.parseUnifiedDiff(diff).hunks;
  const end = diff.includes('\r\n') ? '\r\n' : '\n';
  const lines = [];
  for (const [at, line] of hunk.lines.entries()) {
    if (line.kind !== 'eof' && keeps(line)) lines.push({ text: line.text, open: hunk.lines[at + 1]?.kind === 'eof' });
  }
  return lines.map((line, at) => line.text + endOf(line, { last: at === lines.length - 1, end })).join('');
}

/** Every choice of at least one of the changed lines. */
function choices(diff) {
  const changed = model.changedLineIndices(model.parseUnifiedDiff(diff));
  return Array.from({ length: 2 ** changed.length - 1 }, (_, mask) => changed.filter((__, bit) => ((mask + 1) >> bit) & 1));
}

const added = (line, picked) => line.kind === 'add' && picked.includes(line.index);
const removed = (line, picked) => line.kind === 'remove' && picked.includes(line.index);
/** What staging the picked lines leaves in the index. */
const staged = (picked) => (line) => line.kind === 'context' || added(line, picked) || (line.kind === 'remove' && !picked.includes(line.index));
/** What taking the picked lines back out of the newer text leaves. */
const takenOut = (picked) => (line) => line.kind === 'context' || removed(line, picked) || (line.kind === 'add' && !picked.includes(line.index));

/** Runs `one` for every case and every choice of lines, each from the same start. */
async function everyChoice(side, { start, result, keeps }) {
  const repo = await newRepo();
  let tried = 0;
  for (const [old, now] of CASES) {
    write(repo, old);
    await add(repo);
    await git.run(['commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'old'], repo);
    await start(repo, { old, now });
    const { diff } = await git.sideDiff(repo, 'f.txt', side);
    for (const picked of choices(diff)) {
      await start(repo, { old, now });
      const shown = await git.sideDiff(repo, 'f.txt', side);
      await result.act(repo, shown.diffId, picked);
      assert.equal(await result.read(repo), taking(diff, keeps(picked)), `${JSON.stringify(old)} to ${JSON.stringify(now)}, lines ${picked}`);
      tried += 1;
    }
  }
  return tried;
}

async function unstagedStart(repo, { old, now }) {
  write(repo, old);
  await add(repo);
  write(repo, now);
}

async function stagedStart(repo, { now }) {
  write(repo, now);
  await add(repo);
}

test('staging any of the lines of a file with no last line end takes exactly those', { skip }, async () => {
  const tried = await everyChoice('unstaged', { start: unstagedStart, keeps: staged, result: { act: (repo, id, picked) => git.stageLines(repo, 'f.txt', 'unstaged', id, picked), read: inIndex } });
  assert.ok(tried > 100);
});

test('unstaging any of them takes exactly those out of the index', { skip }, async () => {
  const tried = await everyChoice('staged', { start: stagedStart, keeps: takenOut, result: { act: (repo, id, picked) => git.stageLines(repo, 'f.txt', 'staged', id, picked), read: inIndex } });
  assert.ok(tried > 100);
});

test('discarding any of them takes exactly those out of the working file', { skip }, async () => {
  const tried = await everyChoice('unstaged', { start: unstagedStart, keeps: takenOut, result: { act: (repo, id, picked) => git.stageLines(repo, 'f.txt', 'discard', id, picked), read: onDisk } });
  assert.ok(tried > 100);
});

test('the added line after an unterminated last line is a line of its own in the index', { skip }, async () => {
  for (const [end, old, now, index] of [
    ['LF', 'a\nb\nlast', 'a\nb\nlast changed', 'a\nb\nlast\nlast changed'],
    ['CRLF', 'a\r\nb\r\nlast', 'a\r\nb\r\nlast changed', 'a\r\nb\r\nlast\r\nlast changed'],
    // With no line before it to tell by, the lines added say.
    ['CRLF, of one line', 'last', 'last changed\r\nmore', 'last\r\nmore'],
  ]) {
    const repo = await newRepo();
    await unstagedStart(repo, { old, now });
    const { diff, diffId } = await git.sideDiff(repo, 'f.txt', 'unstaged');
    const picked = model.changedLineIndices(model.parseUnifiedDiff(diff)).slice(-1);
    await git.stageLines(repo, 'f.txt', 'unstaged', diffId, picked);
    assert.equal(await inIndex(repo), index, end);
    await assert.rejects(git.stageLines(repo, 'f.txt', 'unstaged', (await git.sideDiff(repo, 'f.txt', 'unstaged')).diffId, []), /Pick the lines to stage first/);
    assert.equal(await inIndex(repo), index, 'nothing changed with none picked');
  }
});

test('a line put back gets the end of the line before it, in a file with more than one kind', { skip }, async () => {
  const repo = await newRepo();
  await unstagedStart(repo, { old: 'a\r\nb\nc', now: 'a\r\nb\nd' });
  const { diff, diffId } = await git.sideDiff(repo, 'f.txt', 'unstaged');
  await git.stageLines(repo, 'f.txt', 'discard', diffId, model.changedLineIndices(model.parseUnifiedDiff(diff)).slice(0, 1));
  assert.equal(onDisk(repo), 'a\r\nb\nc\nd');
});
