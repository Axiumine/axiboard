// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's own merge queue engine where the two engines' shared scenarios (merge-queue-contract.test.js) do not go:
// refusals, time limits, git commands that fail, and what a failure leaves behind.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, commit, worktree } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { contractRepo, config, by } = require('../testing/merge-queue-contract');
const { folderOf, stateOf, edit, engineWith, failure } = require('../testing/merge-queue-native');
const { createNativeEngine } = require('../src/main/merge-queue/native/native-engine');

const engine = createNativeEngine();
const past = 1000;
const stateNames = async root => (await engine.status(root)).entries.map(entry => [entry.name, entry.state, entry.reason]);

test('a commit sent again takes the place of the one in the queue, under the name of its branch', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  const first = await engine.submit(folder, { ...by('s1'), priority: 'high' });
  const again = await engine.submit(folder, by('s2'));
  assert.equal(again.id, first.id);
  assert.equal((await engine.status(root)).entries.length, 1);
  assert.equal((await engine.status(root)).entries[0].session, 'axiboard://session/s2');

  git(folder, 'checkout', '--quiet', '--detach');
  assert.match((await engine.submit(folder, by('s1'))).name, /^commit-[0-9a-f]{8}$/);
  git(folder, 'checkout', '--quiet', '-b', 'é/Ü');
  assert.equal((await engine.submit(folder, by('s1'))).name, 'item');
  git(folder, 'checkout', '--quiet', '-b', 'Feat/Some.thing');
  assert.equal((await engine.submit(folder, by('s1'))).name, 'feat-some-thing');
});

test('what is in verification is left alone', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  const { id } = await engine.submit(folder, by('s1'));
  edit(root, (state) => { state.entries[0].state = 'verifying'; });
  await assert.rejects(engine.submit(folder, by('s1')), { code: 'refused' });
  commit(folder, { more: 'more\n' }, 'more');
  await assert.rejects(engine.submit(folder, { ...by('s1'), replaces: id }), { code: 'refused' });
  await assert.rejects(engine.cancel(root, id), { code: 'refused' });
});

test('replacing a landed entry, or one that is not there, only sends the commit', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  const { id } = await engine.submit(folder, by('s1'));
  await engine.drain(root);
  commit(folder, { more: 'more\n' }, 'more');
  await engine.submit(folder, { ...by('s1'), replaces: id });
  await engine.submit(work('two'), { ...by('s1'), replaces: 'nothing' });
  assert.deepEqual(await stateNames(root), [['one', 'landed', null], ['one', 'queued', null], ['two', 'queued', null]]);
});

/** A rejected parent with a queued child. */
async function held() {
  const repo = contractRepo();
  const parent = await engine.submit(repo.work('parent', 'BREAK'), by('s1'));
  const child = await engine.submit(repo.work('child'), { ...by('s2'), after: [parent.id] });
  await engine.drain(repo.root);
  return { ...repo, parent, child };
}

test('a failure left beyond its owner\'s window is abandoned when something waits for it', async () => {
  const { root, parent, child } = await held();
  edit(root, (state) => { state.entries[0].ownerExpiresAt = past; });
  await assert.rejects(engine.claim(root, { owner: 'fixer', entryId: parent.id }), { code: 'claimed' });
  await assert.rejects(engine.retry(root, parent.id), { code: 'refused' });
  const drained = await engine.drain(root);
  assert.deepEqual([drained.landed, drained.rejected], [[], []]);
  assert.deepEqual(await stateNames(root), [['parent', 'rejected', 'abandoned']]);
  assert.equal(git(root, 'for-each-ref', 'refs/axiboard-queue').trim(), '');
  assert.ok((await engine.events(root)).some(event => event.kind === 'other'));
  assert.equal((await engine.events(root)).filter(event => event.entryId === child.id && event.kind === 'cancelled').length, 1);
  await assert.rejects(engine.retry(root, parent.id), { code: 'refused' });
});

test('one with nothing waiting stays; a fix sent after the window is a fresh one', async () => {
  const { root, work, parent } = await held();
  edit(root, (state) => {
    state.entries[0].ownerExpiresAt = past;
    state.entries[0].owner = null;
  });
  const again = await engine.submit(work('fixed'), { ...by('s1'), replaces: parent.id });
  assert.deepEqual(await stateNames(root), [['fixed', 'queued', null]]);
  assert.deepEqual((await engine.drain(root)).landed, [again.id]);

  const alone = contractRepo();
  await engine.submit(alone.work('bad', 'BREAK'), by('s1'));
  await engine.drain(alone.root);
  edit(alone.root, (state) => { state.entries[0].ownerExpiresAt = past; });
  await engine.drain(alone.root);
  assert.deepEqual(await stateNames(alone.root), [['bad', 'rejected', 'check-failed']]);
});

test('entries that wait for one another are rejected', async () => {
  const { root, work } = contractRepo();
  const one = await engine.submit(work('one'), by('s1'));
  const two = await engine.submit(work('two'), { ...by('s1'), after: [one.id] });
  edit(root, (state) => { state.entries[0].after = [two.id]; });
  const drained = await engine.drain(root);
  assert.deepEqual([drained.landed, drained.rejected], [[], [one.id, two.id]]);
  assert.deepEqual(await stateNames(root), [['one', 'rejected', 'dependency'], ['two', 'rejected', 'dependency']]);
  const [card] = await engine.failures(root);
  assert.equal(card, undefined);
});

test('a queued entry whose parent was cancelled meanwhile is cancelled', async () => {
  const { root, work } = contractRepo();
  const one = await engine.submit(work('one'), by('s1'));
  const two = await engine.submit(work('two'), { ...by('s1'), after: [one.id] });
  edit(root, (state) => { Object.assign(state.entries[0], { state: 'rejected', reason: 'cancelled' }); });
  assert.deepEqual((await engine.status(root)).blocked, []);
  assert.deepEqual((await engine.drain(root)).rejected, [two.id]);
});

test('what waits for a rejected entry of the same batch stays queued', async () => {
  const { root, work } = contractRepo();
  const bad = await engine.submit(work('bad', 'BREAK'), by('s1'));
  const other = await engine.submit(work('other'), by('s1'));
  const after = { ...by('s2'), after: [bad.id] };
  const one = await engine.submit(work('one'), after);
  const two = await engine.submit(work('two'), after);
  const drained = await engine.drain(root);
  assert.deepEqual([drained.landed, drained.rejected], [[other.id], [bad.id]]);
  assert.deepEqual((await engine.status(root)).blocked.map(row => row.id), [one.id, two.id]);
});

test('an urgent commit goes first, and batches get smaller after a failure', async () => {
  const { root, work } = contractRepo({ extra: 'batch_size = 2' });
  const bad = await engine.submit(work('bad', 'BREAK'), by('s1'));
  await engine.submit(work('low'), { ...by('s1'), priority: 'low' });
  const urgent = await engine.submit(work('urgent'), { ...by('s1'), priority: 'urgent' });
  assert.deepEqual((await engine.drain(root)).landed, [urgent.id]);
  assert.equal(stateOf(root).failures, 1);
  // One at a time now.
  assert.equal((await engine.drain(root)).landed.length, 1);
  assert.equal(stateOf(root).failures, 0);
  assert.equal(stateOf(root).entries.find(entry => entry.id === bad.id).state, 'rejected');
});

test('a failure passes to another owner three times at most', async () => {
  const { root, work } = contractRepo();
  const { id } = await engine.submit(work('bad', 'BREAK'), by('s1'));
  await engine.drain(root);
  const lapse = () => edit(root, (state) => { state.entries[0].claim.expiresAt = past; });
  for (const owner of ['two', 'three', 'four']) {
    await engine.claim(root, { owner, entryId: id });
    lapse();
  }
  await assert.rejects(engine.claim(root, { owner: 'five', entryId: id }), { code: 'claimed' });
  // Its owner may always claim it again, and without naming it too.
  assert.equal((await engine.claim(root, { owner: 'four' })).entryId, id);
  await assert.rejects(engine.claim(root, { owner: 'five' }), { code: 'claimed' });
});

test('a check that takes too long rejects its commit; a drain out of time rejects nothing', async () => {
  const slow = 'node -e "setTimeout(() => {}, 30000)"';
  const repo = contractRepo({ gate: slow });
  const { id } = await engine.submit(repo.work('one'), by('s1'));
  await assert.rejects(engine.drain(repo.root, { timeoutMs: 1500 }), { code: 'timeout' });
  assert.deepEqual(await stateNames(repo.root), [['one', 'queued', null]]);
  commit(repo.root, { '.mq.toml': config({ gate: slow }).replace('name = "verify"', 'name = "verify"\ntimeout_secs = 1') }, 'limit');
  git(repo.root, 'push', '--quiet', 'origin', 'main');
  assert.deepEqual((await engine.drain(repo.root)).rejected, [id]);
  const [card] = await engine.failures(repo.root);
  assert.deepEqual([card.reason, card.summary], ['timeout', "check 'verify' timed out after 1s"]);
  await assert.rejects(engine.drain(repo.root, { timeoutMs: 0 }), { code: 'timeout' });
});

test('the logs of failed checks are kept, the newest only', async () => {
  const { root, work } = contractRepo();
  const logs = path.join(folderOf(root), 'logs');
  fs.mkdirSync(logs, { recursive: true });
  for (let i = 10; i < 40; i++) fs.writeFileSync(path.join(logs, `10000000000${i}-1-1.log`), '');
  await engine.submit(work('bad', 'BREAK'), by('s1'));
  await engine.drain(root);
  assert.equal(fs.readdirSync(logs).length, 20);
  assert.match(fs.readFileSync((await engine.failures(root))[0].logPath, 'utf8'), /not ok 1/);
});

test('a server that refuses the push rejects nothing', async () => {
  const { root, origin, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  const hook = path.join(origin, 'hooks', 'pre-receive');
  fs.writeFileSync(hook, '#!/bin/sh\necho protected branch >&2\nexit 1\n', { mode: 0o755 });
  await assert.rejects(engine.drain(root), { code: 'failed', message: /protected branch/ });
  assert.deepEqual(await stateNames(root), [['one', 'queued', null]]);
  assert.equal(git(root, 'worktree', 'list').trim().split('\n').length, 2);
  fs.rmSync(hook);
  assert.equal((await engine.drain(root)).landed.length, 1);
});

test('a push whose answer was lost has landed; one with no origin left is said', async () => {
  const { root, work, landed } = contractRepo();
  const { id } = await engine.submit(work('one'), by('s1'));
  const lost = engineWith(async (args, folder) => {
    if (!args.includes('push')) return undefined;
    await runGit(args, folder);
    return failure();
  });
  assert.deepEqual((await lost.drain(root)).landed, [id]);
  assert.ok(landed('one'));

  await engine.submit(work('two'), by('s1'));
  let pushed = false;
  const cut = engineWith((args) => {
    if (args.includes('push')) pushed = true;
    return pushed && (args.includes('push') || args[0] === 'fetch') ? failure() : null;
  });
  await assert.rejects(cut.drain(root), { code: 'failed', message: /git push failed/ });
  // What it wrote before the push is read from origin, which has to answer.
  edit(root, (state) => { state.pushing = { commit: 'HEAD~0', entries: [] }; });
  await assert.rejects(engineWith(args => (args[0] === 'fetch' ? failure() : null)).drain(root), { code: 'failed' });
  edit(root, (state) => { state.pushing = { commit: '0000000000000000000000000000000000000001', entries: [] }; });
  assert.equal((await engine.drain(root)).landed.length, 1);
});

test('without origin nothing is verified', async () => {
  const { root, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  await assert.rejects(engineWith(args => (args[0] === 'fetch' ? failure() : null)).drain(root), { code: 'failed', message: /origin/ });
});

test('a target that never stops moving is given up for a while', async () => {
  const { root, work } = contractRepo();
  await engine.submit(work('one'), by('s1'));
  const elsewhere = worktree({ root, base: path.dirname(root) }, 'elsewhere');
  let moves = 0;
  const moving = engineWith((args) => {
    if (args.includes('push')) {
      commit(elsewhere, { [`moved-${++moves}`]: 'x' }, 'moved');
      git(elsewhere, 'push', '--quiet', '--no-verify', 'origin', 'HEAD:main');
    }
    return null;
  });
  await assert.rejects(moving.drain(root), { code: 'busy' });
  assert.equal(moves, 4);
  assert.deepEqual(await stateNames(root), [['one', 'queued', null]]);
});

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
  const refusing = engineWith(args => (args.includes('cherry-pick') && !args.includes('--abort') ? failure(1, 'the signing failed') : null));
  await assert.rejects(refusing.drain(root), { code: 'failed', message: /signing failed/ });
});

test('a git too old for the preflight is said', async () => {
  const { work } = contractRepo();
  const old = engineWith(args => (args[0] === 'merge-tree' ? failure(129, 'unknown option') : null));
  await assert.rejects(old.submit(work('one'), by('s1')), { code: 'failed', message: /2\.38/ });
});

test('a status says how far a folder is behind, and nothing it cannot know', async () => {
  const { root, work } = contractRepo();
  const folder = work('one');
  await engine.submit(folder, by('s1'));
  await engine.drain(root);
  assert.equal((await engine.status(folder)).behindTarget, 1);
  const blind = engineWith(args => (args[0] === 'rev-list' || (args[0] === 'rev-parse' && args.includes('--quiet')) ? failure() : null));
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
  edit(root, (state) => { for (const entry of state.entries) entry.submittedAt = 1; });
  const three = await engine.submit(work('three'), by('s1'));
  edit(root, (state) => { state.entries.find(entry => entry.id === three.id).submittedAt = 1; });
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
  assert.deepEqual((await engine.status(root)).entries.find(entry => entry.name === 'three').after, [fixed.id, two.id]);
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

const refs = root => git(root, 'for-each-ref', '--format=%(refname)', 'refs/axiboard-queue').trim();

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
    if (args[0] === 'update-ref' && args[1] !== '-d') edit(root, (state) => { state.entries = []; });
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
  edit(root, (state) => { Object.assign(state.entries[0], { state: 'rejected', reason: 'cancelled' }); });
  await assert.rejects(engine.cancel(root, id), { code: 'not-found' });
});
