// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A push and a commit that are stopped: all they started ends with them, and a stopped push says where that left the
// remote, which may have moved all the same.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const EventEmitter = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { haveGit, makeRepo, addBareOrigin, run, rmrf } = require('./helpers/git-actions-rig');
const { waitUntil } = require('../testing/wait-until');

const git = require(srcPaths.file('git'));
const service = require(srcPaths.file('git-graph-service'));
const { startStoppable } = require(srcPaths.file('src/main/git-stop'));
const { stoppedPush } = require(srcPaths.file('src/main/git-push-stopped'));

service.init({});

const skip = (!haveGit && 'git not installed') || (process.platform === 'win32' && 'the hooks are shell scripts');
const realPlatform = process.platform;
const made = [];
afterEach(() => {
  mock.restoreAll();
  Object.defineProperty(process, 'platform', { value: realPlatform, configurable: true });
  rmrf(...made.splice(0));
});

const short = async (repo, ref) => (await git.run(['rev-parse', ref], repo)).slice(0, 7);

/** A repository with a commit its origin does not have yet. */
async function ahead() {
  const repo = fs.realpathSync(await makeRepo('axiboard-stopped-'));
  made.push(repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  const bare = await addBareOrigin(repo);
  made.push(bare);
  fs.writeFileSync(path.join(repo, 'README.md'), 'more\n');
  await git.run(['commit', '-q', '--no-gpg-sign', '-am', 'more'], repo);
  return { repo, bare };
}

/** A hook of `gitDir` that says its process and then sleeps far longer than any test, after `first`. */
function sleeper(gitDir, name, first = '') {
  const marker = path.join(gitDir, `${name}.pid`);
  const hook = path.join(gitDir, 'hooks', name);
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\n${first}echo $$ > '${marker}.new'\nmv '${marker}.new' '${marker}'\nexec sleep 120\n`, { mode: 0o755 });
  return marker;
}

/** Whether the process is running: a zombie waits only to be told of. */
function isRunning(pid) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    return !fs.readFileSync(`/proc/${pid}/stat`, 'utf8').includes(') Z ');
  } catch {
    return true;
  }
}

const ended = async (marker) => {
  const pid = Number(fs.readFileSync(marker, 'utf8'));
  assert.ok(await waitUntil(() => !isRunning(pid)), 'the hook ended with git');
};

/** Runs the push as the History does, and cancels it once its hook runs. */
async function cancelled(repo, marker, params) {
  const answer = service.runGitGraphAction(repo, 'pushBranch', params);
  assert.ok(await waitUntil(() => fs.existsSync(marker)), 'the hook started');
  service.cancelGitGraphAction(repo, 'pushBranch');
  return answer;
}

test('a cancelled push ends what it started on a local remote, which is left as it was', { skip }, async () => {
  const { repo, bare } = await ahead();
  const marker = sleeper(bare, 'pre-receive');
  const [mine, theirs] = [await short(repo, 'main'), await short(bare, 'main')];
  const answer = await cancelled(repo, marker, { branch: 'main', remotes: ['origin'] });
  assert.equal(answer.error, `The push was cancelled. What was already sent may have arrived. main on origin is at ${theirs} now, not at your commit ${mine}: look again before pushing.`);
  await ended(marker);
  assert.equal(await short(bare, 'main'), theirs);
});

test('a push cancelled after the remote moved says that it arrived', { skip }, async () => {
  const { repo, bare } = await ahead();
  const marker = sleeper(bare, 'post-receive');
  const mine = await short(repo, 'main');
  const answer = await cancelled(repo, marker, { branch: 'main', remotes: ['origin'] });
  assert.equal(answer.error, `The push was cancelled. What was already sent may have arrived. main on origin is now at your commit ${mine}: it arrived.`);
  await ended(marker);
});

test('a push to several remotes says which it had done and which got nothing', { skip }, async () => {
  const { repo, bare } = await ahead();
  const [first, last] = [`${bare}-first`, `${bare}-last`];
  made.push(first, last);
  for (const [name, dir] of [
    ['first', first],
    ['last', last],
  ]) {
    await git.run(['init', '-q', '--bare', dir], repo);
    await git.run(['remote', 'add', name, dir], repo);
  }
  await git.run(['checkout', '-q', '-b', 'topic'], repo);
  const marker = sleeper(bare, 'pre-receive');
  const answer = await cancelled(repo, marker, { branch: 'topic', remotes: ['first', 'origin', 'last'] });
  assert.equal(answer.error, 'The push was cancelled. What was already sent may have arrived. origin has no branch topic now. Already pushed to first. Nothing was sent to last.');
});

/** Runs an action that pushes, and cancels it once the remote's hook runs. */
async function cancelledAction(repo, bare, { actionId, params }) {
  // The one of a run before would say this hook has started.
  fs.rmSync(path.join(bare, 'pre-receive.pid'), { force: true });
  const marker = sleeper(bare, 'pre-receive');
  const answer = service.runGitGraphAction(repo, actionId, params);
  assert.ok(await waitUntil(() => fs.existsSync(marker)), 'the hook started');
  service.cancelGitGraphAction(repo, actionId);
  const said = await answer;
  await ended(marker);
  return said.error;
}

const SENT = 'The push was cancelled. What was already sent may have arrived.';

test('a cancelled push of a tag, made or there already, ends what it started and says how the remote is', { skip }, async () => {
  const { repo, bare } = await ahead();
  await git.run(['tag', '--no-sign', 'v1'], repo);
  const push = { actionId: 'pushTag', params: { tagName: 'v1', remotes: ['origin'] } };
  assert.equal(await cancelledAction(repo, bare, push), `${SENT} origin has no tag v1 now.`);
  const add = { actionId: 'addTag', params: { name: 'v2', commit: await git.run(['rev-parse', 'HEAD'], repo), type: 'lightweight', pushToRemotes: ['origin'] } };
  assert.equal(await cancelledAction(repo, bare, add), `${SENT} origin has no tag v2 now.`);
});

test('a tag already on the remote is said to have arrived', { skip }, async () => {
  const { repo } = await ahead();
  await git.run(['tag', '--no-sign', 'v1'], repo);
  await git.run(['push', '-q', 'origin', 'refs/tags/v1'], repo);
  const error = await stoppedPush(repo, 'v1', { targets: ['origin'], at: 0, kind: 'tag' });
  assert.equal(error.afterStop, `What was already sent may have arrived. v1 on origin is now at your tag ${await short(repo, 'v1')}: it arrived.`);
});

test('a cancelled removal from a remote ends what it started and says to look there', { skip }, async () => {
  const { repo, bare } = await ahead();
  for (const branch of ['one', 'two']) await git.run(['branch', branch], repo);
  await git.run(['tag', '--no-sign', 'v1'], repo);
  await git.run(['push', '-q', 'origin', 'one', 'two', 'refs/tags/v1'], repo);
  const LOOK = `${SENT} Look at origin before doing it again.`;
  for (const [actionId, params] of [
    ['deleteRemoteBranch', { remote: 'origin', shortName: 'one' }],
    ['deleteBranch', { name: 'two', forceDelete: true, deleteOnRemotes: ['origin'] }],
    ['deleteTag', { name: 'v1', deleteOnRemotes: ['origin'] }],
  ]) {
    assert.equal(await cancelledAction(repo, bare, { actionId, params }), LOOK, actionId);
  }
});

test('a push that runs out of time says the same', { skip }, async () => {
  const { repo, bare } = await ahead();
  sleeper(bare, 'pre-receive');
  service.init({ networkActionTimeoutMs: 300 });
  const answer = await service.runGitGraphAction(repo, 'pushBranch', { branch: 'main', remotes: ['origin'] });
  assert.match(answer.error, /^The push timed out\. What was already sent may have arrived\. main on origin is at \w{7} now/);
});

test('a remote that cannot be read in a few seconds is said so', { skip }, async () => {
  const { repo, bare } = await ahead();
  await git.run(['remote', 'add', 'gone', `${bare}-gone`], repo);
  for (const remote of ['gone', 'never-added']) {
    const error = await stoppedPush(repo, 'main', { targets: [remote], at: 0 });
    assert.equal(error.afterStop, `What was already sent may have arrived. ${remote} could not be read: look at it before pushing again.`);
  }
});

test('a cancelled commit ends its hooks too', { skip }, async () => {
  const { repo } = await ahead();
  const marker = sleeper(path.join(repo, '.git'), 'pre-commit');
  fs.writeFileSync(path.join(repo, 'README.md'), 'again\n');
  await git.run(['add', 'README.md'], repo);
  const controller = new AbortController();
  const commit = run('commitStaged', repo, { message: 'again' }, { signal: controller.signal });
  assert.ok(await waitUntil(() => fs.existsSync(marker)));
  controller.abort();
  await assert.rejects(commit);
  await ended(marker);
});

test('a hook that ignores the signal is ended by force, though git is gone already', { skip }, async () => {
  const { repo } = await ahead();
  const marker = sleeper(path.join(repo, '.git'), 'pre-commit', "trap '' TERM\n");
  fs.writeFileSync(path.join(repo, 'README.md'), 'again\n');
  await git.run(['add', 'README.md'], repo);
  const controller = new AbortController();
  const commit = run('commitStaged', repo, { message: 'again' }, { signal: controller.signal });
  assert.ok(await waitUntil(() => fs.existsSync(marker)));
  controller.abort();
  await assert.rejects(commit);
  await ended(marker);
});

/** cp.spawn as a stand-in: children that never end, and what was run. */
function standIn() {
  const runs = [];
  mock.method(cp, 'spawn', (command, args, options) => {
    const child = Object.assign(new EventEmitter(), { pid: undefined, kill: (signal) => runs.push(['kill', signal]) });
    runs.push([command, args, options.detached]);
    return child;
  });
  return runs;
}

test('a git that does not let go of its output after the forced signal ends the run with an error', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runs = standIn();
  const controller = new AbortController();
  const { child, unstop } = startStoppable({ args: ['push'], cwd: undefined, env: {}, signal: controller.signal });
  const errors = [];
  child.on('error', (err) => errors.push(err.message));
  controller.abort();
  t.mock.timers.tick(2000);
  t.mock.timers.tick(2000);
  assert.deepEqual(errors, ['git push was stopped']);
  assert.deepEqual(runs.slice(1), [
    ['kill', 'SIGTERM'],
    ['kill', 'SIGKILL'],
  ]);
  unstop();
});

test('on Windows the tree is forced at once; a git stopped before it starts is not run', (t) => {
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const runs = standIn();
  const controller = new AbortController();
  const { unstop } = startStoppable({ args: ['push'], cwd: undefined, env: {}, signal: controller.signal });
  controller.abort();
  t.mock.timers.tick(1);
  assert.deepEqual(runs, [
    ['git', ['push'], false],
    ['kill', 'SIGTERM'],
    ['kill', 'SIGKILL'],
  ]);
  unstop();
  assert.throws(() => startStoppable({ args: ['push'], cwd: undefined, env: {}, signal: controller.signal }));
  assert.equal(runs.length, 3);
});
