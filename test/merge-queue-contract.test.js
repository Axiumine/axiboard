// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios both merge queue engines have to pass, with real git: the engine of the app's own
// (src/main/merge-queue/native) always, and git-mq only when asked:
//   AXIBOARD_TEST_GIT_MQ=1 node testing/run-node-tests.mjs test/merge-queue-contract.test.js
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, commit } = require('../testing/merge-queue-repo');
ownGitConfig();

const { contractRepo, by, until, drainApart } = require('../testing/merge-queue-contract');
const { createEngine } = require('../testing/merge-queue-engines');
const { locateGitMq } = require('../src/main/merge-queue/git-mq-program');

const asked = process.env.AXIBOARD_TEST_GIT_MQ === '1';
let skipped = false;
if (!asked) skipped = 'set AXIBOARD_TEST_GIT_MQ=1 to run against the real git-mq';
else if (!locateGitMq()) skipped = 'no git-mq on this computer';

const states = async (engine, root) => Object.fromEntries((await engine.status(root)).entries.map((entry) => [entry.id, entry.state]));
const entryOf = async (engine, root, id) => (await engine.status(root)).entries.find((entry) => entry.id === id);

function scenarios(name) {
  const engine = createEngine(name);
  const open = (options) => contractRepo(options);

  test('three commits land in one batch, and the worktrees stay', async () => {
    const { root, work, landed } = open();
    const folders = ['one', 'two', 'three'].map((file) => work(file));
    const sent = [];
    for (const folder of folders) sent.push((await engine.submit(folder, by(path.basename(folder)))).id);
    const waiting = (await engine.status(root)).entries;
    assert.deepEqual(
      waiting.map((entry) => [entry.state, entry.submittedBy, entry.owner]),
      sent.map(() => ['queued', 'agent', null]),
    );
    const drained = await engine.drain(root);
    assert.deepEqual([drained.landed, drained.rejected, drained.gateRuns], [sent, [], 1]);
    assert.ok(['one', 'two', 'three'].every(landed));
    assert.ok(folders.every((folder) => fs.existsSync(folder)));
    const entry = await entryOf(engine, root, sent[0]);
    assert.deepEqual([entry.state, entry.title, entry.branch, entry.landedCommit !== null, entry.finishedAt !== null], ['landed', 'feat: one', 'one', true, true]);
    await assert.rejects(engine.submit(folders[0], by('one')), { code: 'refused' });
    assert.deepEqual((await engine.drain(root)).landed, []);
  });

  test('the commit that breaks the check is isolated, with its card', async () => {
    const { root, work, landed } = open();
    const good = await engine.submit(work('good'), by('s1'));
    const bad = await engine.submit(work('bad', 'BREAK'), by('s2'));
    const last = await engine.submit(work('last'), by('s3'));
    const drained = await engine.drain(root);
    assert.deepEqual([drained.landed, drained.rejected], [[good.id, last.id], [bad.id]]);
    assert.ok(landed('good') && landed('last') && !landed('BREAK'));
    const [card] = await engine.failures(root);
    assert.deepEqual([card.entryId, card.reason, card.gate, card.exitCode, card.failedTest], [bad.id, 'check-failed', 'verify', 1, 'adds numbers']);
    assert.equal(card.session, 'axiboard://session/s2');
    assert.equal(card.owner, 'agent');
    assert.ok(card.ownerExpiresAt > Date.now());
    const entry = await entryOf(engine, root, bad.id);
    assert.deepEqual([entry.state, entry.reason, entry.owner], ['rejected', 'check-failed', 'agent']);
    const kinds = new Set((await engine.events(root)).map((event) => event.kind));
    for (const kind of ['submitted', 'landed', 'rejected']) assert.ok(kinds.has(kind), kind);
  });

  test('a commit that conflicts with the target is not queued', async () => {
    const { root, work } = open();
    const late = work('late', 'a', 'late\n');
    await engine.submit(work('first', 'a', 'first\n'), by('s1'));
    await engine.drain(root);
    await assert.rejects(engine.submit(late, by('s2')), { code: 'preflight-conflict', files: ['a'] });
    assert.equal((await engine.status(root)).entries.length, 1);
  });

  test('a conflict in a batch rejects that entry alone; it is solved with a merge and sent again', async () => {
    const { root, work, onOrigin, landed } = open();
    const left = await engine.submit(work('left', 'a', 'left\n'), by('s1'));
    const folder = work('right', 'a', 'right\n');
    const right = await engine.submit(folder, by('s2'));
    assert.deepEqual(right.overlaps, [{ entryId: left.id, files: ['a'] }]);
    const other = await engine.submit(work('other'), by('s3'));
    const drained = await engine.drain(root);
    assert.deepEqual([drained.landed, drained.rejected], [[left.id, other.id], [right.id]]);
    assert.equal((await engine.failures(root))[0].reason, 'conflict');
    assert.ok(landed('other'));
    await assert.rejects(engine.sync(folder), { code: 'conflict', files: ['a'] });
    await assert.rejects(engine.submit(folder, by('s2')), { code: 'conflict', files: ['a'] });
    commit(folder, { a: 'left and right\n' }, 'solved');
    const again = await engine.submit(folder, { ...by('s2'), replaces: right.id });
    const second = await engine.drain(root);
    assert.deepEqual([second.landed, second.rejected], [[again.id], []]);
    assert.equal(onOrigin('a'), 'left and right\n');
    assert.deepEqual(await engine.failures(root), []);
  });

  test('cherry-pick lands the commits themselves', async () => {
    const { root, origin, work, landed } = open({ strategy: 'cherry-pick' });
    const folder = work('one');
    commit(folder, { two: 'two\n' }, 'feat: two');
    await engine.submit(folder, by('s1'));
    assert.equal((await engine.drain(root)).landed.length, 1);
    assert.ok(landed('one') && landed('two'));
    assert.equal(git(origin, 'log', '--merges', '--oneline', 'main'), '');
  });

  test('an entry lands after the one it waits for, and is held while that one is rejected', async () => {
    const { root, work, landed } = open();
    const parent = await engine.submit(work('parent', 'BREAK'), by('s1'));
    const child = await engine.submit(work('child'), { ...by('s2'), after: [parent.id] });
    const drained = await engine.drain(root);
    assert.deepEqual([drained.landed, drained.rejected], [[], [parent.id]]);
    assert.deepEqual((await engine.status(root)).blocked, [{ id: child.id, blockedBy: parent.id }]);
    assert.equal((await states(engine, root))[child.id], 'queued');

    const fixed = work('fixed');
    const again = await engine.submit(fixed, { ...by('s1'), replaces: parent.id });
    assert.deepEqual((await entryOf(engine, root, child.id)).after, [again.id]);
    assert.deepEqual((await engine.drain(root)).landed, [again.id, child.id]);
    assert.ok(landed('child') && landed('fixed'));
  });

  test('a commit that waits for a cancelled or unknown entry does not land', async () => {
    const { root, work, landed } = open();
    const parent = await engine.submit(work('parent'), by('s1'));
    await engine.cancel(root, parent.id);
    const folders = [
      [work('child'), parent.id],
      [work('other'), 'nope-12345678'],
    ];
    // git-mq keeps such a commit in the queue; the app's engine does not take it.
    for (const [folder, id] of folders) {
      await engine.submit(folder, { ...by('s2'), after: [id] }).catch((err) => assert.equal(err.code, 'not-found'));
    }
    assert.deepEqual((await engine.drain(root)).landed, []);
    assert.ok(!landed('child') && !landed('other'));
  });

  for (const strategy of ['merge', 'cherry-pick']) {
    test(`${strategy}: a conflict git has a recorded solution for rejects that entry alone`, async () => {
      const { root, work, landed } = open({ strategy });
      git(root, 'config', 'rerere.enabled', 'true');
      git(root, 'config', 'rerere.autoupdate', 'true');
      const solved = work('solved', 'a', 'mine\n');
      const first = work('first', 'a', 'theirs\n');
      // The conflict is solved once by hand, which git records, and the solution is taken back.
      assert.throws(() => git(solved, 'merge', 'first'));
      commit(solved, { a: 'both\n' }, 'solved');
      git(solved, 'reset', '--quiet', '--hard', 'HEAD~1');

      const one = await engine.submit(first, by('s1'));
      const two = await engine.submit(solved, by('s2'));
      const three = await engine.submit(work('third'), by('s3'));
      const drained = await engine.drain(root);
      assert.deepEqual([drained.landed, drained.rejected], [[one.id, three.id], [two.id]]);
      assert.equal((await engine.failures(root))[0].reason, 'conflict');
      assert.ok(landed('third'));
    });
  }

  test('cancel takes the entries that wait for it too', async () => {
    const { root, work } = open();
    const parent = await engine.submit(work('parent'), by('s1'));
    const child = await engine.submit(work('child'), { ...by('s2'), after: [parent.id] });
    const { entry, cancelledToo } = await engine.cancel(root, parent.id);
    assert.deepEqual([entry.id, entry.state, entry.reason, cancelledToo], [parent.id, 'rejected', 'cancelled', [child.id]]);
    assert.deepEqual((await engine.drain(root)).landed, []);
    assert.deepEqual(await engine.failures(root), []);
    // A cancelled entry is forgotten.
    assert.deepEqual((await engine.status(root)).entries, []);
    await assert.rejects(engine.retry(root, parent.id), { code: 'not-found' });
    await assert.rejects(engine.cancel(root, parent.id), { code: 'not-found' });
    await assert.rejects(engine.cancel(root, 'nothing'), { code: 'not-found' });
    await assert.rejects(engine.retry(root, 'nothing'), { code: 'not-found' });
    assert.ok((await engine.events(root)).some((event) => event.kind === 'cancelled'));
  });

  test('a rejected entry can be retried; a landed or queued one cannot', async () => {
    const { root, work } = open();
    const good = await engine.submit(work('good'), by('s1'));
    await assert.rejects(engine.retry(root, good.id), { code: 'refused' });
    const bad = await engine.submit(work('bad', 'BREAK'), by('s2'));
    await engine.drain(root);
    await assert.rejects(engine.retry(root, good.id), { code: 'refused' });
    await assert.rejects(engine.cancel(root, good.id), { code: 'refused' });
    assert.equal((await engine.retry(root, bad.id)).state, 'queued');
    assert.deepEqual((await engine.drain(root)).rejected, [bad.id]);
    assert.ok((await engine.events(root)).some((event) => event.kind === 'retried'));
  });

  test('one who claims a failure keeps it until the claim ends', async () => {
    const { root, work } = open();
    assert.equal(await engine.claim(root, { owner: 'fixer' }), null);
    const bad = await engine.submit(work('bad', 'BREAK'), by('s1'));
    await engine.drain(root);
    // Without naming it, a failure is left to whoever submitted it.
    await assert.rejects(engine.claim(root, { owner: 'fixer' }), { code: 'claimed' });
    const claim = await engine.claim(root, { owner: 'fixer', entryId: bad.id, ttlSeconds: 5 });
    assert.deepEqual([claim.entryId, claim.card.entryId], [bad.id, bad.id]);
    assert.ok(claim.expiresAt > Date.now() - 1000);
    await assert.rejects(engine.claim(root, { owner: 'other', entryId: bad.id }), { code: 'claimed' });
    assert.deepEqual(await engine.failures(root), []);
    assert.equal((await engine.failures(root, { all: true })).length, 1);
    assert.equal((await engine.failures(root, { entryId: bad.id })).length, 1);
    assert.equal((await entryOf(engine, root, bad.id)).owner, 'fixer');
    await until(async () => Date.now() > claim.expiresAt + 1100);
    assert.equal((await engine.claim(root, { owner: 'other', entryId: bad.id })).entryId, bad.id);
    assert.equal(await engine.claim(root, { owner: 'other', entryId: 'nothing' }), null);
    assert.ok((await engine.events(root)).some((event) => event.kind === 'claimed'));
  });

  test('a paused queue takes commits and verifies nothing', async () => {
    const { root, work } = open();
    assert.deepEqual(await engine.pause(root), { paused: true });
    const { id } = await engine.submit(work('one'), by('s1'));
    const held = await engine.drain(root);
    assert.deepEqual([held.paused, held.landed], [true, []]);
    assert.equal((await engine.status(root)).paused, true);
    assert.deepEqual(await engine.resume(root), { paused: false });
    assert.deepEqual((await engine.drain(root)).landed, [id]);
  });

  test('a queue that waits for approval verifies, and pushes when told', async () => {
    const { root, work, landed } = open({ push: 'approve' });
    const { id } = await engine.submit(work('one'), by('s1'));
    const verified = await engine.drain(root);
    assert.deepEqual([verified.awaitingApproval, verified.landed, landed('one')], [true, [], false]);
    assert.equal((await states(engine, root))[id], 'queued');
    const pushed = await engine.drain(root, { push: true });
    assert.deepEqual([pushed.awaitingApproval, pushed.landed, landed('one')], [false, [id], true]);
  });

  test('a target that moved while a batch was verified is verified again', async () => {
    const repo = open();
    const { root, work, landed, origin, hang, waiting } = repo;
    const { id } = await engine.submit(work('one'), by('s1'));
    fs.writeFileSync(hang, '');
    const drain = engine.drain(root);
    await waiting();
    // Someone else pushes to origin.
    const clone = path.join(repo.base, 'elsewhere');
    git(repo.base, 'clone', '--quiet', origin, clone);
    commit(clone, { moved: 'moved\n' }, 'moved');
    git(clone, 'push', '--quiet', 'origin', 'main');
    fs.unlinkSync(hang);
    assert.deepEqual((await drain).landed, [id]);
    assert.ok(landed('one') && landed('moved'));
  });

  test('a drain that is stopped lands nothing, and the next one does', async () => {
    const { root, work, hang, waiting, landed } = open();
    const { id } = await engine.submit(work('one'), by('s1'));
    fs.writeFileSync(hang, '');
    const controller = new AbortController();
    const drain = assert.rejects(engine.drain(root, { signal: controller.signal }), { code: 'stopped' });
    await waiting();
    assert.deepEqual((await engine.status(root)).batch.entries, [id]);
    await assert.rejects(engine.drain(root), { code: 'busy' });
    await assert.rejects(engine.cancel(root, id), { code: 'refused' });
    controller.abort();
    await drain;
    assert.equal(landed('one'), false);
    fs.unlinkSync(hang);
    assert.deepEqual((await engine.drain(root)).landed, [id]);
  });

  test('a drain that died while it verified leaves a queue the next one takes up', async () => {
    const { root, work, hang, waiting, landed } = open();
    const { id } = await engine.submit(work('one'), by('s1'));
    fs.writeFileSync(hang, '');
    const apart = drainApart(root, name);
    await waiting();
    await apart.crash();
    fs.unlinkSync(hang);
    assert.deepEqual((await engine.drain(root)).landed, [id]);
    assert.ok(landed('one'));
    assert.equal((await states(engine, root))[id], 'landed');
    // git-mq keeps a worktree of its own warm; the app's engine takes its own away.
    assert.equal(git(root, 'worktree', 'list').split('\n').filter(Boolean).length, name === 'native' ? 2 : 3);
  });

  test('a commit that was pushed by a drain that died is found landed', async () => {
    const { root, origin, work, base, landed } = open();
    const slow = path.join(base, 'slow-server');
    const { id } = await engine.submit(work('one'), by('s1'));
    const hook = path.join(origin, 'hooks', 'post-receive');
    // The push is done, and the program that pushed is still waiting.
    fs.writeFileSync(hook, `#!/bin/sh\nwhile [ -f '${slow.replaceAll('\\', '/')}' ]; do sleep 0.1; done\n`, { mode: 0o755 });
    fs.writeFileSync(slow, '');
    const apart = drainApart(root, name);
    await until(() => landed('one'));
    await apart.crash();
    fs.unlinkSync(slow);
    fs.unlinkSync(hook);
    await engine.drain(root);
    assert.equal((await states(engine, root))[id], 'landed');
    assert.equal(git(origin, 'rev-list', '--count', '--merges', 'main').trim(), '1');
  });

  test('what cannot be sent is said', async () => {
    const { root, work, base } = open();
    const folder = work('one');
    fs.writeFileSync(path.join(folder, 'unsaved'), 'x');
    await assert.rejects(engine.submit(folder, by('s1')), { code: 'dirty', files: ['unsaved'] });
    await assert.rejects(engine.status(base), { code: 'not-a-repo' });
    const synced = await engine.sync(root);
    assert.deepEqual([synced.targetBranch, synced.behindBefore], ['main', 0]);
  });

  test('a repository without a .mq.toml lands nothing', async () => {
    const { root, work } = open();
    git(root, 'rm', '--quiet', '.mq.toml');
    commit(root, {}, 'gone');
    git(root, 'push', '--quiet', 'origin', 'main');
    const folder = work('one');
    await assert.rejects(engine.submit(folder, by('s1')), { code: 'not-configured' });
    await assert.rejects(engine.drain(root), { code: 'not-configured' });
  });
}

describe('the native engine', { timeout: 300000 }, () => scenarios('native'));
describe('git-mq', { skip: skipped, timeout: 300000 }, () => scenarios('git-mq'));
