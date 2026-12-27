// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue keeps from happening: a rejected entry that never goes away, a commit that changes how the queue
// checks, another session's entry taken over, work that was never sent landing with a fix, and a queue turned off with
// commits still waiting.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, commit, makeRepo, memoryStore } = require('../testing/merge-queue-repo');
ownGitConfig();

const { fixerWorld } = require('../testing/merge-queue-fixers');
const { world, head } = require('../testing/merge-queue-sessions');
const { runGit } = require('../src/main/factory/git-run');
const { changesConfig, configChange } = require('../src/main/merge-queue/config-guard');
const { droppedEntries } = require('../src/main/merge-queue/git-mq-dropped');
const { createGitMqEngine } = require('../src/main/merge-queue/git-mq-engine');
const { queueSetup, queueState } = require('../src/main/merge-queue/tab-state');

const abandoned = (id) => ({ id, state: 'rejected', reason: 'abandoned' });
const json = (value, code = 0) => ({ stdout: JSON.stringify(value), stderr: '', code });
const item = (id, state, reason) => ({ id, state: reason ? { state, reason } : { state } });

test('an abandoned entry that was dropped reads as withdrawn, until the same commit is sent again', async () => {
  const repo = makeRepo();
  const dropped = droppedEntries(runGit);
  const entries = [abandoned('a'), { id: 'b', state: 'rejected', reason: 'check-failed' }];
  assert.equal(await dropped.drop(repo.root, entries, 'b'), false, 'the program cancels that one itself');
  assert.equal(await dropped.drop(repo.root, entries, 'gone'), false);
  assert.equal(await dropped.drop(repo.root, entries, 'a'), true);
  assert.deepEqual(
    (await dropped.read(repo.root, entries)).map((one) => one.reason),
    ['cancelled', 'check-failed'],
  );
  await dropped.restore(repo.root, 'b');
  await dropped.restore(repo.root, 'a');
  assert.deepEqual(
    (await dropped.read(repo.root, entries)).map((one) => one.reason),
    ['abandoned', 'check-failed'],
  );
  // A file that cannot be read drops nothing.
  fs.writeFileSync(path.join(repo.root, '.git', 'mq', 'axiboard-dropped.json'), '{');
  assert.equal((await dropped.read(repo.root, entries))[0].reason, 'abandoned');
  fs.writeFileSync(path.join(repo.root, '.git', 'mq', 'axiboard-dropped.json'), '{}');
  assert.equal((await dropped.read(repo.root, entries))[0].reason, 'abandoned');
});

test('outside a repository nothing is dropped', async () => {
  const none = droppedEntries(async () => ({ code: 128, stdout: '', stderr: '' }));
  assert.equal(await none.drop('/x', [abandoned('a')], 'a'), false);
  await none.restore('/x', 'a');
  assert.equal((await none.read('/x', [abandoned('a')]))[0].reason, 'abandoned');
});

test('an abandoned entry is taken out, and one a commit replaced leaves too', async () => {
  const repo = makeRepo();
  const items = [item('old', 'quarantined', 'abandoned'), item('other', 'quarantined', 'abandoned')];
  const answers = {
    doctor: () => json({ common_dir: path.join(repo.root, '.git'), target_branch: 'main', trusted_config_on_target: true }),
    status: () => json({ items }),
    cancel: () => ({ stdout: '', stderr: "error: item 'x' not found\n", code: 1 }),
    submit: () => json({ id: 'new', state: { state: 'queued' } }),
  };
  const engine = createGitMqEngine({ run: async (args) => answers[args[0]](), git: runGit, platform: 'linux' });
  const reasons = async () => (await engine.status(repo.root)).entries.map((entry) => entry.reason);
  await engine.submit(repo.root, { session: 's', owner: 'o', replaces: 'old' });
  assert.deepEqual(await reasons(), ['cancelled', 'abandoned']);
  assert.equal((await engine.cancel(repo.root, 'other')).entry.reason, 'cancelled');
  assert.deepEqual(await reasons(), ['cancelled', 'cancelled']);
  await assert.rejects(engine.cancel(repo.root, 'never'), /no such entry/);
});

test('a commit that changes .mq.toml is told apart, sent or waiting', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const plain = head(w.one);
  w.work(w.one, '.mq.toml', '[queue]');
  assert.equal(await changesConfig(runGit, w.one, 'main', plain), false);
  assert.equal(await changesConfig(runGit, w.one, 'main', head(w.one)), true);
  assert.equal(await changesConfig(runGit, w.one, 'no-such-branch', head(w.one)), false);
  const entry = (commit, state = 'queued') => ({ name: 'one', title: 'feat: gate', commit, state });
  const status = (entries) => ({ targetBranch: 'main', entries });
  assert.match(await configChange(runGit, w.repo.root, status([entry(null), entry(plain), entry(head(w.one))])), /"feat: gate" changes \.mq\.toml/);
  assert.equal(await configChange(runGit, w.repo.root, status([entry(head(w.one), 'landed')])), null);
  const refused = await w.call('s1', 'land');
  assert.match(refused.error, /changes \.mq\.toml/);
  assert.equal(w.engine.entries.length, 0);
});

test('a second session in a worktree does not take over the entry of the first', async () => {
  const w = world();
  w.host.open('s3', w.one);
  w.work(w.one, 'b.txt');
  const first = (await w.call('s1', 'land')).value;
  const second = (await w.call('s3', 'land')).value;
  assert.equal(second.id, first.id);
  assert.match(second.note, /Another session sent this commit already/);
  assert.equal(w.engine.asked.filter(([name]) => name === 'submit').length, 1);
});

test('once its time has passed the same commit can be sent again, and its outcome is still told', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const first = (await w.call('s1', 'land')).value;
  w.engine.reject(first.id);
  w.engine.find(first.id).ownerExpiresAt = 10;
  assert.equal((await w.call('s1', 'land')).ok, false, 'not while its time runs');
  w.clock.now = 11;
  const again = (await w.call('s1', 'land')).value;
  assert.equal(again.id, first.id);
  assert.deepEqual(Object.keys(w.store.getSetting('mergeQueueSent:p')), [first.id]);
});

test('the sender reads why after its time, though the queue refuses the claim', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const first = (await w.call('s1', 'land')).value;
  w.engine.reject(first.id);
  const { QueueError } = require('../src/main/merge-queue/engine');
  w.engine.claim = async () => {
    throw new QueueError('claimed', 'This failure is with whoever submitted it.');
  };
  assert.ok((await w.call('s1', 'take_failure')).text.includes(`Entry ${first.id} was rejected`));
  w.engine.claim = async () => {
    throw new QueueError('failed', 'locked');
  };
  assert.equal((await w.call('s1', 'take_failure')).error, 'locked');
});

test('a worktree with later work is not given to a fixer', async () => {
  for (const spoil of [(w) => commit(w.one, { 'wip.txt': 'x' }, 'WIP'), (w) => fs.writeFileSync(path.join(w.one, 'draft.txt'), 'x')]) {
    const w = fixerWorld();
    const id = await w.rejected();
    const rejected = head(w.one);
    w.close('s1');
    spoil(w);
    await w.fixers.start('p', id);
    assert.equal(w.sessions.made[0].startPoint, rejected);
  }
});

test('the tab says what cannot be retried and who shares the repository', async () => {
  const entries = [{ id: 'a', name: 'a', state: 'rejected', reason: 'abandoned', submittedBy: null, session: null, ownerExpiresAt: null }];
  const state = await queueState(
    {
      service: {
        view: () => ({ enabled: true, repository: '/repo', landing: 'approve', status: { targetBranch: 'main', entries, blocked: [] } }),
        sharing: () => [{ name: 'Other', landing: 'approve', config: null }],
      },
      engine: { failures: async () => [] },
      host: { squadMembers: () => [] },
      fixers: { fixOf: () => null, auto: () => false },
    },
    'p',
  );
  assert.equal(state.items[0].failure.retry, false);
  assert.deepEqual(state.sharedWith, ['Other']);
});

test('before it is turned on: the whole command, the own file and who has the queue on already', async () => {
  const repo = makeRepo({ 'package.json': '{"scripts":{"test":"node --test"}}', 'package-lock.json': '{}', '.mq.toml': '[[gates]]\nrun = "make all"\n' });
  const bare = makeRepo({ 'package.json': '{"scripts":{"test":"node --test"}}', 'package-lock.json': '{}' });
  fs.writeFileSync(path.join(bare.root, '.mq.toml'), 'written');
  const deps = {
    git: runGit,
    store: memoryStore(),
    program: () => 'git-mq',
    checkCommand: () => '',
    service: {
      repositories: async () => [repo.root, bare.root],
      sharing: (_projectId, root) => (root === bare.root ? [{ name: 'Shop', landing: 'approve', config: 'written' }] : []),
    },
  };
  const [own, shared] = (await queueSetup(deps, 'p')).repositories;
  assert.match(own.ownConfig, /run = "make all"/);
  assert.equal(own.shared, null);
  assert.equal(shared.ownConfig, null, 'the file Axiboard wrote for another project is not its own');
  assert.match(shared.gate, /npm ci[\s\S]*npm test/);
  assert.deepEqual(shared.shared, { projects: ['Shop'], landing: 'approve' });
});
