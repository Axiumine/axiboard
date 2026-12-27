// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of merge-queue-native-flow.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, commit } = require('../testing/merge-queue-repo');
ownGitConfig();
const { contractRepo, config, by } = require('../testing/merge-queue-contract');
const { edit, engineWith, failure } = require('../testing/merge-queue-native');
const { createNativeEngine } = require('../src/main/merge-queue/native/native-engine');

const engine = createNativeEngine();
const past = 1000;
const stateNames = async (root) => (await engine.status(root)).entries.map((entry) => [entry.name, entry.state, entry.reason]);

/** A rejected parent with a queued child. */
async function held() {
  const repo = contractRepo();
  const parent = await engine.submit(repo.work('parent', 'BREAK'), by('s1'));
  const child = await engine.submit(repo.work('child'), { ...by('s2'), after: [parent.id] });
  await engine.drain(repo.root);
  return { ...repo, parent, child };
}

test('a merge that a hook refuses rejects nothing', async () => {
  const { root, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  const hook = path.join(root, '.git', 'hooks', 'commit-msg');
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  await assert.rejects(engine.drain(root), { code: 'failed', message: /git merge failed/ });
  assert.deepEqual(await stateNames(root), [['one', 'queued', null]]);
});

test('cherry-pick: a conflict rejects the commit, what is there already is left out, a refusal is said', async () => {
  const { root, work, onOrigin } = contractRepo({ strategy: 'cherry-pick' });
  const left = await engine.submit(work('left', 'a', 'left\n'), by('s1'));
  const right = await engine.submit(work('right', 'a', 'right\n'), by('s2'));
  // The same change as two commits: the second has nothing left.
  const twice = work('twice', 'b', 'b\n');
  commit(twice, { b: 'b2\n' }, 'b2');
  const same = work('same', 'b', 'b2\n');
  const whole = await engine.submit(twice, by('s3'));
  const half = await engine.submit(same, by('s4'));
  const drained = await engine.drain(root);
  assert.deepEqual([drained.landed, drained.rejected], [[left.id, whole.id, half.id], [right.id]]);
  assert.equal(onOrigin('b'), 'b2\n');

  await engine.submit(work('more'), by('s5'));
  const refusing = engineWith((args) => (args.includes('cherry-pick') && !args.includes('--abort') ? failure(1, 'the signing failed') : null));
  await assert.rejects(refusing.drain(root), { code: 'failed', message: /signing failed/ });
});

test('a git too old for the preflight is said', async () => {
  const { work } = contractRepo();
  const old = engineWith((args) => (args[0] === 'merge-tree' ? failure(129, 'unknown option') : null));
  await assert.rejects(old.submit(work('one'), by('s1')), { code: 'failed', message: /2\.38/ });
});

test('a status says how far a folder is behind, and nothing it cannot know', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  await engine.submit(folder, by('s1'));
  await engine.drain(root);
  assert.equal((await engine.status(folder)).behindTarget, 1);
  const blind = engineWith((args) => (args[0] === 'rev-list' || (args[0] === 'rev-parse' && args.includes('--quiet')) ? failure() : null));
  const status = await blind.status(folder);
  assert.deepEqual([status.targetCommit, status.behindTarget], [null, 0]);
});

test('nothing has happened in a new queue', async () => {
  const { root } = contractRepo();
  assert.deepEqual(await engine.events(root), []);
  assert.deepEqual(await engine.failures(root), []);
});

test('a batch that waits for approval stops at the first half that passes', async () => {
  const { root, work } = contractRepo({ push: 'approve' });
  await engine.submit(work('one'), by('s1'));
  await engine.submit(work('bad', 'BREAK'), by('s1'));
  const drained = await engine.drain(root);
  assert.deepEqual([drained.awaitingApproval, drained.landed, drained.rejected], [true, [], []]);
});

test('batches keep their size when the file asks, and equal commits go by name', async () => {
  const { root, work } = contractRepo({ extra: 'adaptive_batch = false\nbatch_size = 2' });
  await engine.submit(work('bad', 'BREAK'), by('s1'));
  const two = await engine.submit(work('two'), by('s1'));
  const one = await engine.submit(work('one'), by('s1'));
  await engine.drain(root);
  edit(root, (state) => {
    for (const entry of state.entries) entry.submittedAt = 1;
  });
  const three = await engine.submit(work('three'), by('s1'));
  edit(root, (state) => {
    state.entries.find((entry) => entry.id === three.id).submittedAt = 1;
  });
  assert.deepEqual((await engine.drain(root)).landed, [one.id, three.id]);
  assert.ok(two.id);
});

test('an abandoned entry can be taken out, and one nobody owned is named so', async () => {
  const { root, parent } = await held();
  edit(root, (state) => {
    state.entries[0].ownerExpiresAt = past;
    state.entries[0].owner = null;
  });
  await engine.drain(root);
  assert.match((await engine.status(root)).entries[0].summary, /owner unknown/);
  assert.deepEqual((await engine.cancel(root, parent.id)).cancelledToo, []);
  assert.deepEqual(await stateNames(root), []);
  await assert.rejects(engine.cancel(root, parent.id), { code: 'not-found' });
});

test('a commit without a message has no title, and what waits for two keeps the other', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  git(folder, 'commit', '--quiet', '--allow-empty', '--allow-empty-message', '-m', '');
  const one = await engine.submit(folder, by('s1'));
  assert.equal((await engine.status(root)).entries[0].title, null);
  const two = await engine.submit(work('two'), by('s1'));
  await engine.submit(work('three'), { ...by('s1'), after: [one.id, two.id] });
  const fixed = await engine.submit(work('fixed'), { ...by('s1'), replaces: one.id });
  assert.deepEqual((await engine.status(root)).entries.find((entry) => entry.name === 'three').after, [fixed.id, two.id]);
});

test('the checks run in their order, and one that a signal ends has no exit code', { skip: process.platform === 'win32' && 'sh syntax' }, async () => {
  const gates = 'name = "first"\nrun = "true"\n\n[[gates]]\nname = "second"\nrun = "kill -9 $$"';
  const { root, work } = contractRepo();
  commit(root, { '.mq.toml': config().replace(/name = "verify"\nrun = .*/, () => gates) }, 'two checks');
  git(root, 'push', '--quiet', 'origin', 'main');
  await engine.submit(work('one'), by('s1'));
  await engine.drain(root);
  const [card] = await engine.failures(root);
  assert.deepEqual([card.gate, card.exitCode, card.summary], ['second', null, "check 'second' failed with exit code none"]);
});

const refs = (root) => git(root, 'for-each-ref', '--format=%(refname)', 'refs/axiboard-queue').trim();

test('a commit cannot wait for an entry the queue does not know', async () => {
  const { root, work } = contractRepo();
  const parent = await engine.submit(work('parent'), by('s1'));
  await engine.cancel(root, parent.id);
  const child = work('child');
  for (const id of [parent.id, 'nope-12345678']) {
    await assert.rejects(engine.submit(child, { ...by('s2'), after: [id] }), (err) => err.code === 'not-found' && err.message.includes(id));
  }
  assert.deepEqual(await stateNames(root), []);
  assert.equal(refs(root), '');
});

test('an entry cancelled while its child is being sent refuses the child, and keeps no ref of it', async () => {
  const { root, work } = contractRepo();
  const parent = await engine.submit(work('parent'), by('s1'));
  const late = engineWith((args) => {
    // Just before the child is written down, the parent goes.
    if (args[0] === 'update-ref' && args[1] !== '-d')
      edit(root, (state) => {
        state.entries = [];
      });
    return null;
  });
  await assert.rejects(late.submit(work('child'), { ...by('s2'), after: [parent.id] }), { code: 'not-found' });
  assert.equal(refs(root), `refs/axiboard-queue/entries/${parent.id}`);
});

/** A cherry-pick queue whose target moved, and a session's worktree that has seen it. */
function moved(files = { c: 'c\n' }, strategy = 'cherry-pick') {
  const repo = contractRepo({ strategy });
  const folder = repo.work('one');
  commit(repo.root, files, 'moved');
  git(repo.root, 'push', '--quiet', 'origin', 'main');
  return { ...repo, folder };
}

const refusal = { code: 'refused', message: /merge commit/ };

test('cherry-pick: a merge commit that adds to what git merges is refused, as it would be left out', async () => {
  const { root, folder } = moved();
  git(folder, 'merge', '--quiet', '--no-ff', '--no-commit', 'main');
  commit(folder, { adapt: 'adapt\n' }, 'merge and adapt');
  await assert.rejects(engine.submit(folder, by('s1')), refusal);
  assert.deepEqual(await stateNames(root), []);
});

test('cherry-pick: a conflict solved in a merge commit is refused when it is sent', async () => {
  const { folder } = moved({ one: 'theirs\n' });
  assert.throws(() => git(folder, 'merge', 'main'));
  commit(folder, { one: 'both\n' }, 'solved');
  await assert.rejects(engine.submit(folder, by('s1')), refusal);
});

test('cherry-pick: a merge of more than two commits is refused', async () => {
  const { folder, work } = moved();
  work('two');
  work('three');
  git(folder, 'merge', '--quiet', '--no-edit', 'two', 'three');
  await assert.rejects(engine.submit(folder, by('s1')), refusal);
});

test('cherry-pick: a merge commit git would make itself is taken', async () => {
  const { root, folder, landed } = moved();
  git(folder, 'merge', '--quiet', '--no-edit', 'main');
  const { id } = await engine.submit(folder, by('s1'));
  assert.deepEqual((await engine.drain(root)).landed, [id]);
  assert.ok(landed('one'));
});

test('merge: a merge commit that adds to what git merges lands whole', async () => {
  const { root, folder, landed } = moved({ c: 'c\n' }, 'merge');
  git(folder, 'merge', '--quiet', '--no-ff', '--no-commit', 'main');
  commit(folder, { adapt: 'adapt\n' }, 'merge and adapt');
  await engine.submit(folder, by('s1'));
  await engine.drain(root);
  assert.ok(landed('adapt'));
});

test('cherry-pick: a conflict with the target asks for commits without a merge', async () => {
  const { folder } = moved({ one: 'theirs\n' });
  await assert.rejects(engine.submit(folder, by('s1')), { code: 'preflight-conflict', files: ['one'], message: /without a merge commit/ });
});

test('a state that was cut is set aside, and the queue starts again', async () => {
  const { root, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  const dir = path.join(root, '.git', 'axiboard-queue');
  for (const cut of ['', '{"version":1,"entr']) {
    fs.writeFileSync(path.join(dir, 'state.json'), cut);
    assert.deepEqual((await engine.status(root)).entries, []);
    assert.equal(fs.existsSync(path.join(dir, 'state.json')), false);
    const last = (await engine.events(root)).at(-1);
    assert.equal(last.kind, 'other');
    const [, name] = last.detail.match(/(state\.unreadable-\d+\.json)/);
    assert.equal(fs.readFileSync(path.join(dir, name), 'utf8'), cut);
    fs.rmSync(path.join(dir, name));
  }
  await engine.submit(work('two'), by('s1'));
  assert.equal((await engine.status(root)).entries.length, 1);
});

test('a state of another version is left where it is', async () => {
  const { root, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  const file = path.join(root, '.git', 'axiboard-queue', 'state.json');
  fs.writeFileSync(file, '{"version":2,"entries":[]}');
  await assert.rejects(engine.status(root), { code: 'failed' });
  assert.equal(fs.readFileSync(file, 'utf8'), '{"version":2,"entries":[]}');
});

test('an entry that was withdrawn cannot be withdrawn again while the state still holds it', async () => {
  const { root, work } = contractRepo();
  const { id } = await engine.submit(work('one'), by('s1'));
  edit(root, (state) => {
    Object.assign(state.entries[0], { state: 'rejected', reason: 'cancelled' });
  });
  await assert.rejects(engine.cancel(root, id), { code: 'not-found' });
});
