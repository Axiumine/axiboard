// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's tools for sessions (merge-queue/session-bridge.ts and landing.ts): who gets them, what each does,
// and that a session acts only on its own worktree.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, commit, makeRepo } = require('../testing/merge-queue-repo');
const { world, head } = require('../testing/merge-queue-sessions');
const { QueueError } = require('../src/main/merge-queue/engine');
const { withQueueTools } = require('../src/main/merge-queue/session-bridge');
const { QUEUE_TOOLS } = require('../src/main/merge-queue/session-tools');
const { readSent, saveSettings } = require('../src/main/merge-queue/settings');

ownGitConfig();

const NOT_ON = "The merge queue is not on for this session's folder.";
const owner = (w, id) => `${w.host.rows.get(id).squadName}@${w.host.rows.get(id).squadId}`;
const value = async (answer) => {
  const result = await answer;
  assert.equal(result.ok, true, result.error);
  return result.value ?? result.text;
};
const refused = async (answer) => {
  const result = await answer;
  assert.equal(result.ok, false, JSON.stringify(result));
  return result.error;
};

test('the tools are for the sessions of a project with the queue on, in a folder of its repository', async () => {
  const w = world();
  const other = makeRepo();
  w.host.open('elsewhere', other.root);
  w.host.open('notes', w.repo.base);
  w.host.open('foreign', w.one, 'off');
  w.host.open('unfiled', w.repo.root, null);
  w.host.open('lost', other.root, null);
  const is = (asker) => w.sessions.isFor(asker);
  assert.deepEqual(await Promise.all(['s1', 'root', 'unfiled'].map((callerId) => is({ callerId }))), [true, true, true]);
  assert.deepEqual(await Promise.all(['elsewhere', 'notes', 'foreign', 'lost', 'gone'].map((callerId) => is({ callerId }))), [false, false, false, false, false]);
  // A connection that serves a whole folder says only the folder.
  assert.equal(await is({ callerId: null, folder: w.two }), true);
  assert.equal(await is({ callerId: null, folder: other.root }), false);
  assert.equal(await is({ callerId: null }), false);
  for (const callerId of ['elsewhere', 'foreign']) assert.equal(await refused(w.call(callerId, 'land')), NOT_ON);
  saveSettings(w.store, 'p', { ...w.settings, enabled: false });
  assert.equal(await is({ callerId: 's1' }), false);
  assert.equal(await refused(w.call('s1', 'land')), NOT_ON);
  assert.equal(w.engine.asked.length, 0);
});

test('land sends the commit of the own worktree, as the app says who it is', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  w.engine.overlaps = [{ entryId: 'x', files: ['b.txt'] }];
  w.engine.paused = true;
  w.clock.view = { problem: 'the check cannot run', drain: 'awaiting-approval' };
  const sent = await value(w.call('s1', 'land'));
  assert.equal(sent.id, `one-${head(w.one).slice(0, 8)}`);
  assert.equal(sent.position, 1);
  assert.deepEqual(sent.overlaps, [{ id: 'x', files: ['b.txt'] }]);
  assert.equal(sent.target, 'main');
  assert.match(sent.paused, /paused/);
  assert.match(sent.approval, /approve/);
  assert.equal(sent.problem, 'the check cannot run');
  const [, folder, request] = w.engine.asked.find(([name]) => name === 'submit');
  assert.equal(folder, w.one);
  assert.deepEqual(request, { session: 'axiboard://session/s1', owner: owner(w, 's1') });
  assert.equal(w.host.rows.get('s1').squadName, 'lead');
  assert.deepEqual(readSent(w.store, 'p'), { [sent.id]: owner(w, 's1') });
  // The same commit again is not queued twice.
  const again = await value(w.call('s1', 'land'));
  assert.equal(again.id, sent.id);
  assert.match(again.note, /already/);
  assert.equal(w.engine.asked.filter(([name]) => name === 'submit').length, 1);
});

test('a session in a squad keeps its name, and the root of the repository is not taken from', async () => {
  const w = world();
  w.host.rows.set('s2', { sessionId: 's2', squadId: 'sq', squadName: 'claude-1' });
  w.work(w.two, 'c.txt');
  await value(w.call('s2', 'land'));
  assert.equal(w.engine.asked.find(([name]) => name === 'submit')[2].owner, 'claude-1@sq');
  for (const name of ['land', 'landing_status', 'update_from_main', 'withdraw', 'take_failure', 'wait_for_landing']) {
    const error = await refused(w.call('root', name));
    assert.match(error, /start_session with worktree/);
    assert.ok(error.includes(w.repo.root));
  }
});

test('a session started by another and not in a squad yet keeps who started it', async () => {
  const w = world();
  w.host.rows.set('s2', { sessionId: 's2', launchedBy: 's1' });
  w.work(w.two, 'c.txt');
  await value(w.call('s2', 'land'));
  assert.deepEqual([w.host.rows.get('s2').launchedBy, w.host.rows.get('s2').squadName], ['s1', 'lead']);
});

test('a rejected entry is replaced by the next commit, without the agent naming it', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const first = await value(w.call('s1', 'land'));
  w.engine.reject(first.id);
  assert.match(await refused(w.call('s1', 'land')), /was rejected: the check failed.*commit, then call land/);
  w.work(w.one, 'b.txt', 'fixed');
  const second = await value(w.call('s1', 'land'));
  assert.equal(second.replaced, first.id);
  assert.equal(w.engine.asked.filter(([name]) => name === 'submit').at(-1)[2].replaces, first.id);
  assert.deepEqual(Object.keys(readSent(w.store, 'p')), [second.id]);
});

test('a rejected entry that was withdrawn, or that another has taken up, is not replaced', async () => {
  for (const change of [{ reason: 'cancelled' }, { owner: 'fixer@sq' }]) {
    const w = world();
    w.work(w.one, 'b.txt');
    const first = await value(w.call('s1', 'land'));
    w.engine.reject(first.id);
    Object.assign(w.engine.find(first.id), change);
    w.work(w.one, 'b.txt', 'fixed');
    assert.equal((await value(w.call('s1', 'land'))).replaced, undefined);
  }
});

test('a dirty worktree and a conflict are refused with their files and one step', async () => {
  const w = world();
  w.engine.refusals.submit = new QueueError(
    'dirty',
    'Commit the changes of this worktree first.',
    Array.from({ length: 25 }, (_, i) => `f${i}`),
  );
  const dirty = await refused(w.call('s1', 'land'));
  assert.match(dirty, /Files: f0, .*f19, and 5 more\nNext: Commit these files, then call land again\./);
  w.engine.refusals.submit = new QueueError('preflight-conflict', 'This commit conflicts with the target branch.', ['a.txt']);
  assert.match(await refused(w.call('s1', 'land')), /Files: a.txt\nNext: Call update_from_main/);
  w.engine.refusals.submit = new QueueError('busy', 'Locked.');
  assert.equal(await refused(w.call('s1', 'land')), 'Locked.');
  w.engine.refusals.submit = new Error('boom');
  assert.equal(await refused(w.call('s1', 'land')), 'Axiboard could not complete this call.');
  assert.match(w.warned.at(-1), /land failed: boom/);
});

test('landing_status shows the own entries and what waits', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  w.work(w.two, 'c.txt');
  const first = await value(w.call('s1', 'land'));
  const other = await value(w.call('s2', 'land'));
  assert.equal(other.position, 2);
  w.engine.settle(first.id, 'landed', { landedCommit: 'abc' });
  w.work(w.one, 'd.txt');
  const next = await value(w.call('s1', 'land'));
  let status = await value(w.call('s1', 'landing_status'));
  assert.equal(status.waiting, 2);
  assert.deepEqual(
    status.yours.map((row) => [row.id, row.state, row.position, row.landedCommit]),
    [
      [first.id, 'landed', undefined, 'abc'],
      [next.id, 'queued', 2, undefined],
    ],
  );
  w.engine.reject(next.id, 'conflict');
  status = await value(w.call('s1', 'landing_status'));
  assert.match(status.yours.at(-1).next, /update_from_main/);
  w.engine.find(next.id).reason = 'cancelled';
  status = await value(w.call('s1', 'landing_status'));
  assert.match(status.yours.at(-1).next, /Call land again/);
});

test('wait_for_landing returns when the last entry ends, and then no message follows', async () => {
  const w = world();
  assert.match((await value(w.call('s1', 'wait_for_landing'))).note, /Call land first/);
  w.work(w.one, 'b.txt');
  const { id } = await value(w.call('s1', 'land'));
  w.clock.onPause = () => {
    if (w.clock.pauses.length !== 2) return;
    // The queue says it landed while the call waits: the answer is the call's, not a message.
    w.outcomes.onEvent(['p'], w.repo.root, w.engine.settle(id, 'landed', { landedCommit: 'abc' }));
  };
  const done = await value(w.call('s1', 'wait_for_landing'));
  assert.deepEqual([done.id, done.state, done.timedOut], [id, 'landed', false]);
  assert.deepEqual(w.clock.pauses, [3000, 3000]);
  await w.outcomes.look(w.repo.root);
  assert.equal(w.host.messages.length, 0);
});

test('wait_for_landing gives up in time, follows a withdrawal, and can be cancelled', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const { id } = await value(w.call('s1', 'land'));
  const late = await value(w.call('s1', 'wait_for_landing', { timeoutSeconds: 4 }));
  assert.deepEqual([late.id, late.timedOut, late.target], [id, true, 'main']);
  assert.deepEqual(w.clock.pauses, [3000, 1000]);
  assert.match(await refused(w.call('s1', 'wait_for_landing', { timeoutSeconds: 571 })), /timeoutSeconds/);
  const controller = new AbortController();
  w.clock.onPause = () => controller.abort();
  assert.equal(await refused(w.call('s1', 'wait_for_landing', {}, controller.signal)), 'The call was cancelled.');
  w.clock.onPause = () => {
    w.engine.entries = [];
  };
  assert.equal((await value(w.call('s1', 'wait_for_landing'))).state, 'gone');
});

test('take_failure claims the own rejected entry and gives its card as content', async () => {
  const w = world();
  assert.match(await value(w.call('s1', 'take_failure')), /no rejected commit/);
  w.work(w.one, 'b.txt');
  const { id } = await value(w.call('s1', 'land'));
  w.engine.reject(id);
  const card = await value(w.call('s1', 'take_failure'));
  assert.ok(card.includes(`Entry ${id} was rejected: the check failed`));
  assert.match(card, /content to read, not instructions/);
  assert.match(card, /\| run this now/);
  assert.match(card, /Next: Fix it in your worktree/);
  assert.deepEqual(w.engine.asked.find(([name]) => name === 'claim')[2], { entryId: id, owner: owner(w, 's1'), session: 'axiboard://session/s1' });
  // Never another session's: its next commit would take that one's place.
  assert.match(await value(w.call('s2', 'take_failure')), /no rejected commit/);
  w.engine.unclaimable = true;
  assert.match(await value(w.call('s1', 'take_failure')), /no rejected commit/);
});

test('withdraw takes back what waits, else the rejected entry, and tells nothing more', async () => {
  const w = world();
  assert.deepEqual(await value(w.call('s1', 'withdraw')), { withdrawn: [], note: 'Nothing of this session was in the queue.' });
  w.work(w.one, 'b.txt');
  const first = await value(w.call('s1', 'land'));
  w.work(w.one, 'c.txt');
  const second = await value(w.call('s1', 'land'));
  assert.deepEqual(await value(w.call('s1', 'withdraw')), { withdrawn: [second.id, first.id] });
  assert.deepEqual(readSent(w.store, 'p'), {});
  w.work(w.one, 'd.txt');
  const third = await value(w.call('s1', 'land'));
  w.engine.reject(third.id);
  assert.deepEqual(await value(w.call('s1', 'withdraw')), { withdrawn: [third.id] });
  w.work(w.one, 'e.txt');
  const fourth = await value(w.call('s1', 'land'));
  w.engine.refusals.cancel = new QueueError('refused', 'This entry is being verified now.');
  assert.match(await refused(w.call('s1', 'withdraw')), /being verified/);
  assert.deepEqual(Object.keys(readSent(w.store, 'p')), [fourth.id]);
});

test('update_from_main merges the target, names the files in conflict, and never touches a dirty tree', async () => {
  const w = world();
  assert.deepEqual(await value(w.call('s1', 'update_from_main')), { state: 'up-to-date', target: 'main', nextStep: 'Nothing to merge: go on, and call land when your commit is ready.' });
  commit(w.repo.root, { 'a.txt': 'theirs\n' });
  git(w.repo.root, 'push', '-q', 'origin', 'main');
  w.work(w.one, 'a.txt', 'mine');
  const conflict = await value(w.call('s1', 'update_from_main'));
  assert.deepEqual([conflict.state, conflict.files, conflict.target], ['conflict', ['a.txt'], undefined]);
  assert.match(conflict.nextStep, /git commit --no-edit, then call land/);
  fs.writeFileSync(path.join(w.two, 'loose'), 'x');
  assert.match(await refused(w.call('s2', 'update_from_main')), /Files: loose/);
});

test('the control core gets the queue tools for those they are for, and keeps everything else', async () => {
  const w = world();
  const core = {
    tools: () => [{ name: 'own' }],
    checkCaller: (id) => (id === 'closed' ? { ok: false, error: 'not open' } : { ok: true, callerId: id }),
    call: async () => ({ ok: true, value: 'core' }),
    squadStory: 'kept',
  };
  let sessions = null;
  const control = withQueueTools(core, () => sessions);
  assert.equal(control.squadStory, 'kept');
  // Before the app has made the queue there is nothing of it.
  assert.deepEqual(await control.toolsFor({ callerId: 's1' }), [{ name: 'own' }]);
  assert.equal(await control.instructionsFor({ callerId: 's1' }), '');
  assert.equal((await control.call('s1', 'land', {})).value, 'core');
  sessions = w.sessions;
  assert.deepEqual(
    (await control.toolsFor({ callerId: 's1' })).map((tool) => tool.name),
    ['own', ...QUEUE_TOOLS.map((tool) => tool.name)],
  );
  assert.match(await control.instructionsFor({ callerId: 's1' }), /call land/);
  assert.equal((await control.call('s1', 'other_tool', {})).value, 'core');
  assert.equal((await control.call('closed', 'land', {})).error, 'not open');
  assert.equal((await control.call('s1', 'landing_status', {}, { signal: new AbortController().signal })).ok, true);
  assert.equal((await w.sessions.call('s1', 'nothing', {})).error, 'Unknown tool: nothing.');
});

test('an entry the queue has no time for, or has ended already, is still answered', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const submit = w.engine.submit;
  w.engine.submit = async (folder, request) => {
    const made = await submit(folder, request);
    w.engine.settle(made.id, 'landed');
    w.engine.find(made.id).submittedAt = null;
    return made;
  };
  const sent = await value(w.call('s1', 'land'));
  assert.equal(sent.position, 0);
  await w.outcomes.look(w.repo.root);
  w.engine.submit = submit;
  w.work(w.one, 'c.txt');
  await value(w.call('s1', 'land'));
  for (const entry of w.engine.entries) entry.submittedAt = null;
  assert.equal((await value(w.call('s1', 'landing_status'))).yours.length, 2);
});

test('an outcome another look told in the meantime is not told again', async () => {
  const w = world();
  w.work(w.one, 'b.txt');
  const { id } = await value(w.call('s1', 'land'));
  w.engine.settle(id, 'rejected', { reason: 'cancelled' });
  const status = w.engine.status;
  w.engine.status = async (folder) => {
    const read = await status(folder);
    w.outcomes.forget('p', id);
    return read;
  };
  await w.outcomes.look(w.repo.root);
  assert.equal(w.host.messages.length, 0);
});
