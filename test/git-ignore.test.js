// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Adding to .gitignore when a row stands for a whole folder: with more untracked files than the status list holds, a new
// folder is one entry and looks like a file, so git.ignorePaths takes it only from a caller that says it knows.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const git = require(srcPaths.file('git'));
const { runEachRecord } = require(srcPaths.file('git-exec'));

// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const dirs = [];
afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const sh = (repo, ...args) => cp.spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' }).stdout;
const write = (repo, file, text = 'x\n') => {
  fs.mkdirSync(path.join(repo, path.dirname(file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};

function emptyRepo() {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ignore-')));
  dirs.push(repo);
  sh(repo, 'init', '-q', '-b', 'main');
  sh(repo, 'config', 'user.email', 'test@example.com');
  sh(repo, 'config', 'user.name', 'Test');
  return repo;
}

/** A repository with a changed tracked file, a new file, and two new folders: `build/` (3 files and an ignored one) and `dist/` (1). */
function repoWithFolders() {
  const repo = emptyRepo();
  write(repo, '.gitignore', '*.log\n');
  write(repo, 'tracked.txt');
  write(repo, 'src/kept.txt');
  sh(repo, 'add', '-A');
  sh(repo, 'commit', '-q', '-m', 'init');
  write(repo, 'tracked.txt', 'changed\n');
  write(repo, 'note.txt');
  for (const file of ['build/a', 'build/b', 'build/deep/c', 'build/run.log', 'dist/a', 'src/new/n']) write(repo, file);
  return repo;
}

/** The status list is too long for its buffer, so git.ts reads the short one, with each new folder as one entry. */
function shortList() {
  const real = cp.execFile;
  const overflow = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  mock.method(cp, 'execFile', (file, args, options, done) => (args.includes('--untracked-files=all') ? done(overflow, '', '') : real(file, args, options, done)));
}

const ignoreFile = (repo) => fs.readFileSync(path.join(repo, '.gitignore'), 'utf8');
const staged = (repo) => sh(repo, 'diff', '--cached', '--name-only');

test('the snapshot says when its untracked folders are one entry each, and only then', { skip }, async () => {
  const repo = repoWithFolders();
  assert.equal('untrackedFolded' in (await git.snapshot(repo)), false);
  shortList();
  const shown = await git.snapshot(repo);
  assert.equal(shown.untrackedFolded, true);
  assert.deepEqual(
    shown.changes.map((change) => change.path),
    ['tracked.txt', 'build/', 'dist/', 'note.txt', 'src/new/'],
  );
});

test('a folder shown as one entry is not ignored by a caller that did not say it is a folder', { skip }, async () => {
  const repo = repoWithFolders();
  shortList();
  // As the row sends it, and without its slash.
  for (const sent of ['build/', 'build']) {
    const answer = await git.ignorePaths(repo, [sent]);
    assert.equal(answer.ok, false);
    assert.equal(answer.code, 'FOLDER');
    assert.deepEqual(answer.folders, [{ path: 'build/', files: 3 }]);
    assert.match(answer.error, /“build\/” is a whole folder.*3 files now.*every file put there later.*Nothing was added/);
  }
  assert.equal(ignoreFile(repo), '*.log\n');
});

test('a selection with a folder in it changes nothing at all until every folder is agreed to, untracking too', { skip }, async () => {
  const repo = repoWithFolders();
  shortList();
  const selection = ['note.txt', 'build/', 'dist/', 'tracked.txt'];
  for (const untrack of [false, true]) {
    const answer = await git.ignorePaths(repo, selection, { untrack });
    assert.deepEqual(answer.folders, [
      { path: 'build/', files: 3 },
      { path: 'dist/', files: 1 },
    ]);
    assert.match(answer.error, /“build\/” \(3 files now\), “dist\/” \(1 file now\) are whole folders/);
    const half = await git.ignorePaths(repo, selection, { untrack, folders: ['build/'] });
    assert.deepEqual(half.folders, [{ path: 'dist/', files: 1 }]);
  }
  assert.equal(ignoreFile(repo), '*.log\n');
  assert.equal(staged(repo), '');

  const result = await git.ignorePaths(repo, selection, { untrack: true, folders: ['build/', 'dist'] });
  assert.deepEqual(result, { patterns: ['/note.txt', '/build/', '/dist/', '/tracked.txt'], untracked: 1 });
  assert.equal(ignoreFile(repo), '*.log\n/note.txt\n/build/\n/dist/\n/tracked.txt\n');
  assert.equal(staged(repo), 'tracked.txt\n');
});

test('in a short list, a file, a file inside a new folder and a folder picked for what it holds are ignored as before', { skip }, async () => {
  const repo = repoWithFolders();
  shortList();
  const result = await git.ignorePaths(repo, ['note.txt', 'build/a', 'src']);
  assert.deepEqual(result, { patterns: ['/note.txt', '/build/a', '/src/'], untracked: 0 });
});

test('a repository inside an ordinary one, listed as one entry with every file named, is ignored as before', { skip }, async () => {
  const repo = emptyRepo();
  fs.mkdirSync(path.join(repo, 'inner'));
  sh(path.join(repo, 'inner'), 'init', '-q');
  write(repo, 'inner/f.txt');
  assert.deepEqual(await git.ignorePaths(repo, ['inner/']), { patterns: ['/inner/'], untracked: 0 });
});

test('a row read as one entry, sent after the list became whole again, is still a folder nobody listed', { skip }, async () => {
  const repo = repoWithFolders();
  const answer = await git.ignorePaths(repo, ['build/']);
  assert.deepEqual(answer.folders, [{ path: 'build/', files: 3 }]);
  assert.deepEqual(await git.ignorePaths(repo, ['build/'], { folders: ['build/'] }), { patterns: ['/build/'], untracked: 0 });
});

test('the number of files is left out when it is not known', { skip }, async () => {
  const repo = repoWithFolders();
  fs.mkdirSync(path.join(repo, 'build', 'inner'));
  sh(path.join(repo, 'build', 'inner'), 'init', '-q');
  write(repo, 'build/inner/f.txt');
  shortList();
  const answer = await git.ignorePaths(repo, ['build/']);
  assert.deepEqual(answer.folders, [{ path: 'build/', files: null }]);
  assert.doesNotMatch(answer.error, /files? now/);

  mock.method(cp, 'spawn', () => {
    throw new Error('no git');
  });
  assert.deepEqual((await git.ignorePaths(repo, ['dist/'])).folders, [{ path: 'dist/', files: null }]);
});

/** A git that is never started: `say(child)` plays what it does. */
function spawnStandIn(say) {
  mock.method(cp, 'spawn', (file, args, options) => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), options, killed: [] });
    child.kill = (signal) => {
      child.killed.push(signal);
    };
    setImmediate(() => say(child));
    return child;
  });
}

test('records are read one by one as they arrive, however they are cut', async () => {
  spawnStandIn((child) => {
    child.stdout.write('a\0b');
    child.stdout.write('c\0');
    child.stdout.end(() => child.emit('close', 0));
  });
  const seen = [];
  await runEachRecord(['ls-files', '-z'], '/r', (record) => seen.push(record));
  assert.deepEqual(seen, ['a', 'bc']);
});

const turn = () => new Promise((resolve) => setImmediate(resolve));

test('a git that does not stop when told to is not waited for: the read ends at its time limit, and hears nothing more', async () => {
  let child;
  spawnStandIn((started) => {
    child = started;
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  const seen = [];
  let outcome;
  runEachRecord(['--literal-pathspecs', 'ls-files'], '/r', (record) => seen.push(record), 5000).then(
    () => {
      outcome = 'done';
    },
    (err) => {
      outcome = `${err.code} ${err.message}`;
    },
  );
  await turn();
  mock.timers.tick(4999);
  await turn();
  assert.equal(outcome, undefined);
  mock.timers.tick(1);
  await turn();
  assert.equal(outcome, 'ETIMEDOUT git ls-files did not answer within 5 s');
  assert.deepEqual(child.killed, ['SIGKILL'], 'a signal that cannot be ignored');
  // What it prints, and how it ends, after that changes nothing.
  child.stdout.write('late\0');
  child.emit('close', 0);
  child.emit('error', new Error('late'));
  await turn();
  assert.deepEqual(seen, []);
});

test('a git that fails, or that something else stops, rejects', async () => {
  spawnStandIn((child) => {
    child.stderr.write('fatal: no\n');
    setImmediate(() => child.emit('close', 128));
  });
  await assert.rejects(
    runEachRecord(['ls-files'], '/r', () => {}),
    /^Error: fatal: no$/,
  );
  spawnStandIn((child) => child.emit('close', 1));
  await assert.rejects(
    runEachRecord(['ls-files'], '/r', () => {}),
    /^Error: git ls-files failed$/,
  );
  // No exit code: stopped by a signal that was not this read's.
  spawnStandIn((child) => child.emit('close', null));
  await assert.rejects(
    runEachRecord(['--literal-pathspecs', 'ls-files'], '/r', () => {}),
    /^Error: git ls-files failed$/,
  );
  spawnStandIn((child) => child.emit('error', new Error('spawn git ENOENT')));
  await assert.rejects(
    runEachRecord(['ls-files'], '/r', () => {}),
    /ENOENT/,
  );
});
