// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a git that fails says on its two outputs (git-said.ts): a hook may write to either, and what a pre-push hook
// writes to standard output stays there.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { haveGit, makeRepo, addBareOrigin, run, rmrf } = require('./helpers/git-actions-rig');

const git = require(srcPaths.file('git'));
const { bothOutputs, inOrder, lastLines, linesTold } = require(srcPaths.file('src/main/git-said'));
const { runHooked } = require(srcPaths.file('src/main/git-exec'));

const skip = (!haveGit && 'git not installed') || (process.platform === 'win32' && 'the hooks are shell scripts');
const made = [];
afterEach(() => {
  mock.restoreAll();
  rmrf(...made.splice(0));
});

async function repoWithOrigin() {
  const repo = fs.realpathSync(await makeRepo('axiboard-hooks-'));
  made.push(repo);
  made.push(await addBareOrigin(repo));
  // A hooks folder set for the whole computer would take this one's place.
  await git.run(['config', 'core.hooksPath', path.join(repo, '.git', 'hooks')], repo);
  return repo;
}

function hook(repo, name, script) {
  fs.mkdirSync(path.join(repo, '.git', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.git', 'hooks', name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
}

const why = (promise) =>
  promise.then(
    () => assert.fail('it does not go through'),
    (err) => err.message,
  );

test('the pieces of two outputs are put together as they come, each line on its own', () => {
  const said = [];
  const add = inOrder((text) => said.push(text));
  add('stdout', 'running the checks... ');
  add('stdout', '');
  add('stderr', Buffer.from('error: failed\n'));
  add('stdout', 'half ');
  add('stdout', 'a line\r');
  add('stderr', 'end');
  assert.equal(said.join(''), 'running the checks... \nerror: failed\nhalf a line\rend');
});

test('of what was said the last lines are kept, and only so much of the end', () => {
  const said = bothOutputs();
  assert.equal(said.lines(), '');
  said.add('stdout', `${'x'.repeat(40_000)}\n`);
  said.add('stdout', Array.from({ length: 12 }, (_, at) => `line ${at}`).join('\n\n'));
  said.add('stderr', 'error: no\n');
  assert.deepEqual(said.lines().split('\n'), ['line 3', 'line 4', 'line 5', 'line 6', 'line 7', 'line 8', 'line 9', 'line 10', 'line 11', 'error: no']);
  assert.equal(lastLines('  \r\none\r\n\r\ntwo\r\n'), 'one\ntwo');
});

test('each line of an output is told as it ends, the one left open at the end', () => {
  const told = [];
  const lines = linesTold((line) => told.push(line));
  lines.hear('one\r\n  two  \r50%');
  lines.hear(Buffer.from('\rthr'));
  assert.deepEqual(told, ['one', 'two', '50%']);
  lines.end();
  lines.end();
  assert.deepEqual(told, ['one', 'two', '50%', 'thr']);
  const nobody = linesTold(undefined);
  assert.doesNotThrow(() => {
    nobody.hear('heard by nobody\n');
    nobody.end();
  });
});

test('a push that failed says what came on both outputs in that order, and tells every line of both', async () => {
  mock.method(cp, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setImmediate(() => {
      child.stdout.emit('data', 'the check says no\n');
      child.stderr.emit('data', Buffer.from('one warning\n'));
      child.stdout.emit('data', 'and why');
      child.stderr.emit('data', Buffer.from('error: failed to push some refs'));
      child.emit('close', 1);
    });
    return child;
  });
  const told = [];
  const message = await why(run('pushBranch', '/nowhere', { branch: 'main', remotes: ['origin'] }, { onProgress: (line) => told.push(line) }));
  assert.equal(message, 'the check says no\none warning\nand why\nerror: failed to push some refs');
  assert.deepEqual(told, ['the check says no', 'one warning', 'and why', 'error: failed to push some refs']);
});

test('a pre-push hook that writes to standard output is heard: its end in the error, all of it as it runs', { skip }, async () => {
  const repo = await repoWithOrigin();
  hook(repo, 'pre-push', 'i=1\nwhile [ $i -le 150 ]; do echo "hook line $i"; i=$((i + 1)); done\nexit 1');
  const told = [];
  const message = await why(run('pushBranch', repo, { branch: 'main', remotes: ['origin'] }, { onProgress: (line) => told.push(line) }));
  assert.match(message, /^hook line 150$/m);
  assert.equal(message.split('\n').length, 10);
  assert.ok(told.some((line) => line.includes('failed to push some refs')));
  assert.equal(told.filter((line) => line.startsWith('hook line ')).length, 150);
});

test('a merge that conflicts says where, which git writes to standard output alone', { skip }, async () => {
  const repo = await repoWithOrigin();
  // With rerere set for the whole computer, git would say something on standard error too.
  await git.run(['config', 'rerere.enabled', 'false'], repo);
  const commit = async (text) => {
    fs.writeFileSync(path.join(repo, 'README.md'), text);
    await git.run(['commit', '-q', '--no-gpg-sign', '-am', text.trim()], repo);
  };
  await git.run(['checkout', '-q', '-b', 'topic'], repo);
  await commit('theirs\n');
  await git.run(['checkout', '-q', 'main'], repo);
  await commit('ours\n');
  assert.match(await why(run('merge', repo, { ref: 'topic', refType: 'branch' })), /CONFLICT .*README\.md/);
});

test('a git of the hooks says both outputs when it fails, what git says when they are silent, and its answer else', { skip }, async () => {
  const repo = await repoWithOrigin();
  assert.equal(await runHooked(['rev-parse', '--abbrev-ref', 'HEAD'], repo), 'main');
  hook(repo, 'pre-push', 'echo "only on stdout"\nexit 1');
  const message = await why(runHooked(['push', 'origin', 'main:other'], repo));
  assert.match(message, /^only on stdout$/m);
  assert.match(message, /failed to push some refs/);
  fs.writeFileSync(path.join(repo, 'README.md'), 'changed\n');
  assert.match(await why(runHooked(['diff', '--quiet'], repo)), /^Command failed: git diff --quiet/);
});

test('of a git cut short for all it wrote, the error says that, not lines of its answer', async () => {
  const over = Object.assign(new Error('stdout maxBuffer length exceeded'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' });
  mock.method(cp, 'execFile', (command, args, options, done) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stdin: { on() {}, end() {} } });
    setImmediate(() => {
      child.stdout.emit('data', 'all checks passed\n');
      done(over, 'all checks passed\n', '');
    });
    return child;
  });
  assert.equal(await why(runHooked(['push', 'origin', 'main'], '/nowhere')), 'stdout maxBuffer length exceeded');
  assert.equal(await why(run('merge', '/nowhere', { ref: 'topic', refType: 'branch' })), 'stdout maxBuffer length exceeded');
});

test('a commit that fails says what came on both outputs, as they came', { skip }, async () => {
  const repo = await repoWithOrigin();
  fs.writeFileSync(path.join(repo, 'README.md'), 'changed\n');
  await git.run(['add', 'README.md'], repo);
  mock.method(cp, 'spawn', () => {
    const output = () => Object.assign(new EventEmitter(), { destroy() {} });
    const child = Object.assign(new EventEmitter(), { stdout: output(), stderr: output(), stdin: { on() {}, end() {} } });
    setImmediate(() => {
      child.stderr.emit('data', 'the hook says no\n');
      child.stdout.emit('data', 'nothing to commit');
      child.emit('close', 1);
    });
    return child;
  });
  assert.equal(await why(run('commitStaged', repo, { message: 'second' })), 'the hook says no\nnothing to commit');
});
