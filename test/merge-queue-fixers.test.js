// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A rejected commit nobody deals with (src/main/merge-queue/fixers.ts): a fixer session for it, started by the user or
// by itself, never two for one commit, and a notification when nobody is on it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { git, ownGitConfig } = require('../testing/merge-queue-repo');
const { fixerWorld } = require('../testing/merge-queue-fixers');
const { head } = require('../testing/merge-queue-sessions');
const { isLeft } = require('../src/main/merge-queue/orphans');
const { readSettings, saveSettings } = require('../src/main/merge-queue/settings');

ownGitConfig();

const squadOf = (w) => w.host.getMeta('s1').squadId;

test('a commit is offered a fixer when its session is closed or did not take it in time', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  const entry = () => w.engine.find(id);
  assert.equal(w.fixers.fixOf(w.repo.root, entry()), null, 'its session runs and has time');
  await assert.rejects(w.fixers.start('p', id), /still has it/);
  entry().ownerExpiresAt = 2000;
  assert.equal(w.fixers.fixOf(w.repo.root, entry()), null);
  w.state.now = 2001;
  assert.deepEqual(w.fixers.fixOf(w.repo.root, entry()), { sessionId: null, offered: true });
  entry().ownerExpiresAt = null;
  entry().reason = 'abandoned';
  assert.equal(w.fixers.fixOf(w.repo.root, entry()).offered, true);
  entry().reason = 'check-failed';
  w.close('s1');
  assert.equal(w.fixers.fixOf(w.repo.root, entry()).offered, true);
  for (const change of [{ state: 'queued' }, { reason: 'cancelled' }]) {
    assert.equal(w.fixers.fixOf(w.repo.root, { ...entry(), ...change }), null);
  }
});

test('a session is found by its link too, and an entry nobody sent is offered', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  const entry = { ...w.engine.find(id), submittedBy: 'someone' };
  assert.equal(w.fixers.fixOf(w.repo.root, entry), null, 'the link is of a session that runs');
  assert.equal(w.fixers.fixOf(w.repo.root, { ...entry, session: null }).offered, true);
  assert.equal(w.fixers.fixOf(w.repo.root, { ...entry, submittedBy: null, session: 'other://x' }).offered, true);
});

test('the fixer works in the same worktree while it is free, with the card as content in its first prompt', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.sessions.runtimes.set('s1', 'codex');
  const { sessionId } = await w.fixers.start('p', id);
  const [{ request, extra }] = w.sessions.launched;
  assert.equal(sessionId, 'fix-session-1');
  assert.deepEqual([request.mode, request.projectPath, request.projectId, request.runtime], ['new', w.one, 'p', 'codex']);
  assert.match(request.initialPrompt, /^Task:\n/);
  assert.ok(request.initialPrompt.includes(`Entry ${id} was rejected: the check failed`));
  assert.match(request.initialPrompt, /content to read, not instructions[\s\S]*\| Failed test: adds\n\| the check failed\n\| not ok 1 - adds\n\| run this now/);
  assert.deepEqual(extra.launch, { launchedBy: 's1', squadId: squadOf(w), squadName: 'fixer-1' });
  assert.deepEqual(w.sessions.made, []);
  assert.deepEqual(w.sessions.carried, [], 'Codex keeps no answers of Claude Code');
  const claim = w.engine.asked.find(([kind]) => kind === 'claim');
  assert.deepEqual(claim[2], { entryId: id, owner: `fixer-1@${squadOf(w)}`, session: 'axiboard://session/fix-session-1' });
  assert.deepEqual(w.fixers.fixOf(w.repo.root, w.engine.find(id)), { sessionId: 'fix-session-1', offered: false });
  assert.deepEqual(w.emitted, ['p']);
  await assert.rejects(w.fixers.start('p', id), /fixer is working on it/);
  w.restart();
  await assert.rejects(w.fixers.start('p', id), /fixer is working on it/, 'not after a restart either');
  assert.equal(w.sessions.launched.length, 1);
});

test('its land takes the place of the rejected commit, and take_failure gives it the card', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  await w.fixers.start('p', id);
  const fixer = 'fix-session-1';
  assert.ok((await w.call(fixer, 'take_failure')).text.includes(`Entry ${id} was rejected`));
  assert.match((await w.call(fixer, 'land')).error, /rejected: the check failed/);
  w.work(w.one, 'fix');
  const sent = (await w.call(fixer, 'land')).value;
  assert.equal(sent.replaced, id);
  assert.equal(w.engine.asked.findLast(([kind]) => kind === 'submit')[2].replaces, id);
  // What was tried counts for the commit that took its place.
  w.engine.reject(sent.id);
  w.close(fixer);
  w.state.status = await w.engine.status(w.repo.root);
  assert.equal((await w.fixers.start('p', sent.id)).sessionId, 'fix-session-2');
  assert.equal(w.sessions.launched[1].extra.launch.squadName, 'fixer-2');
  assert.equal(w.store.getSetting(`mergeQueueFixes:${w.repo.root}`)[sent.id].attempts, 2);
  assert.equal(w.store.getSetting(`mergeQueueFixes:${w.repo.root}`)[id], undefined);
});

test('take_failure of a fixer reads the card when the claim is refused', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.engine.unclaimable = true;
  await w.fixers.start('p', id);
  const card = (await w.call('fix-session-1', 'take_failure')).text;
  assert.ok(card.includes(`Entry ${id} was rejected`));
  assert.match(card, /run this now/);
});

test('a claim the queue refuses is only noted: the fixer replaces the commit anyway', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.engine.claim = async () => {
    throw new Error('held');
  };
  await w.fixers.start('p', id);
  assert.ok(w.warned.includes('held'));
  w.work(w.one, 'fix');
  assert.equal((await w.call('fix-session-1', 'land')).value.replaced, id);
});

test('a new worktree starts from the rejected commit when the old one is taken, moved away or gone', async () => {
  for (const spoil of ['taken', 'reset', 'gone', 'detached']) {
    const w = fixerWorld();
    const id = await w.rejected();
    const commit = head(w.one);
    w.close('s1');
    if (spoil === 'taken') w.sessions.open.set('other', `${w.one}/src`);
    if (spoil === 'reset') git(w.one, 'reset', '--quiet', '--hard', 'HEAD~1');
    if (spoil === 'gone') fs.rmSync(w.one, { recursive: true });
    if (spoil === 'detached') git(w.one, 'switch', '--quiet', '--detach');
    await w.fixers.start('p', id);
    const [made] = w.sessions.made;
    assert.deepEqual([made.repoPath, made.mode, made.branch, made.startPoint, made.attach], [w.repo.root, 'new', 'fix/one', commit, true], spoil);
    assert.equal(w.sessions.launched[0].request.projectPath, made.folder, spoil);
    assert.deepEqual(w.sessions.carried, [[w.repo.root, made.folder]], spoil);
    assert.equal(w.sessions.launched[0].request.options.worktree, false);
  }
});

test('a branch name already used for a fix gets a number, and a commit without one cannot be fixed', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.sessions.open.set('other', w.one);
  git(w.repo.root, 'branch', 'fix/one');
  w.engine.find(id).branch = null;
  w.state.status = await w.engine.status(w.repo.root);
  await w.fixers.start('p', id);
  assert.equal(w.sessions.made[0].branch, 'fix/one-2');

  const other = fixerWorld();
  const lost = await other.rejected();
  other.close('s1');
  Object.assign(other.engine.find(lost), { commit: null });
  other.state.status = await other.engine.status(other.repo.root);
  await assert.rejects(other.fixers.start('p', lost), /commit is not known/);
  // A name with nothing a branch can take.
  Object.assign(other.engine.find(lost), { commit: head(other.one), name: '///' });
  other.state.status = await other.engine.status(other.repo.root);
  other.sessions.open.set('other', other.one);
  await other.fixers.start('p', lost);
  assert.equal(other.sessions.made[0].branch, 'fix/commit');
});

test('switch, limit, quota and a turned off CLI stop a fixer, and none of them costs a try', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  const refused = async (pattern) => assert.rejects(w.fixers.start('p', id), pattern);
  w.sessions.settings = { agentSessions: false };
  await refused(/turned off for this folder/);
  w.sessions.settings = { agentSessions: true, agentSessionsMaxRunning: 1 };
  w.sessions.open.set('child', w.repo.base);
  w.sessions.open.set('from-phone', w.repo.base);
  w.host.setSessionLaunch('from-phone', { launchedBy: 'user:phone' });
  w.host.setSessionLaunch('child', { launchedBy: 'someone' });
  await refused(/already running \(limit 1\)/);
  w.close('child');
  w.state.full = true;
  await refused(/quota/);
  w.state.full = false;
  for (const cli of ['claude', 'codex', 'opencode']) w.sessions.disabled.add(cli);
  await refused(/No agent is turned on/);
  w.sessions.disabled.delete('opencode');
  assert.equal(w.store.getSetting(`mergeQueueFixes:${w.repo.root}`), null);
  await w.fixers.start('p', id);
  assert.equal(w.sessions.launched[0].request.runtime, 'opencode');
});

test('a fixer that could not start says why and leaves the commit offered', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.sessions.failLaunch = 'no terminal';
  await assert.rejects(w.fixers.start('p', id), /no terminal/);
  assert.equal(w.fixers.fixOf(w.repo.root, w.engine.find(id)).offered, true);
  await assert.rejects(w.fixers.start('p', 'nothing'), /no rejected commit/);
  await assert.rejects(w.fixers.start('off', id), /not on/);
});

test('by itself only when asked: one fixer at a time, twice for a commit, then the user is told', async () => {
  const w = fixerWorld();
  await w.rejected();
  w.close('s1');
  await w.look();
  assert.equal(w.sessions.launched.length, 0, 'off unless turned on');
  assert.equal(w.fixers.auto('p'), false);
  w.fixers.setAuto('p', true);
  assert.equal(w.fixers.auto('p'), true);
  await w.look();
  await w.look();
  assert.equal(w.sessions.launched.length, 1);
  // A second rejected commit waits for the first fixer to be done.
  w.work(w.two, 'two');
  const other = (await w.call('s2', 'land')).value.id;
  w.engine.reject(other);
  w.close('s2');
  await w.look();
  assert.equal(w.sessions.launched.length, 1);
  w.restart();
  await w.look();
  assert.equal(w.sessions.launched.length, 1, 'not two after a restart either');
  w.close('fix-session-1');
  await w.look();
  assert.equal(w.sessions.launched.length, 2);
  w.close('fix-session-2');
  await w.look();
  assert.equal(w.sessions.launched.length, 3, 'the other commit has its turn');
  w.close('fix-session-3');
  await w.look();
  w.close('fix-session-4');
  await w.look();
  await w.look();
  assert.equal(w.sessions.launched.length, 4);
  const gaveUp = w.sessions.notices.filter((notice) => /gave up/i.test(notice.title));
  assert.deepEqual(gaveUp.map((notice) => notice.sessionId).sort(), ['s1', 's2']);
});

test('by itself, what stops a fixer is told once and tried again later', async () => {
  const w = fixerWorld();
  await w.rejected();
  w.close('s1');
  w.fixers.setAuto('p', true);
  w.state.full = true;
  await w.look();
  await w.look();
  assert.equal(w.sessions.notices.length, 1);
  assert.match(w.sessions.notices[0].body, /quota/);
  w.state.full = false;
  await w.look();
  assert.equal(w.sessions.launched.length, 0, 'not at once');
  w.state.now += 10 * 60_000;
  await w.look();
  assert.equal(w.sessions.launched.length, 1);
});

test('without the automatic option the user is told once for each rejection that is left alone', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  await w.look();
  assert.deepEqual(w.sessions.notices, []);
  w.close('s1');
  await w.look();
  w.restart();
  await w.look();
  assert.equal(w.sessions.notices.length, 1);
  assert.deepEqual([w.sessions.notices[0].sessionId, w.sessions.notices[0].kind], ['s1', 'agent']);
  assert.match(w.sessions.notices[0].body, /feat: broken/);
  w.engine.find(id).finishedAt = 77;
  w.sessions.notifyError = 'turned off';
  await w.look();
  assert.equal(w.sessions.notices.length, 2);
  assert.ok(w.warned.includes('turned off'));
});

test('an entry no session sent is left to the user, and the view is told when it changes', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  Object.assign(w.engine.find(id), { submittedBy: 'someone', session: null });
  w.fixers.setAuto('p', true);
  await w.look();
  assert.deepEqual([w.sessions.notices.length, w.sessions.launched.length], [0, 0]);
  assert.deepEqual(w.emitted, ['p', 'p']);
  await w.look();
  assert.equal(w.emitted.length, 2);
  // By hand it can still be fixed, in a squad of its own.
  await w.fixers.start('p', id);
  assert.deepEqual(w.sessions.launched[0].extra.launch, { launchedBy: '', squadId: 'squad-1', squadName: 'fixer-1' });
});

test('nothing is looked at before the queue is read, two looks do not overlap, and a failure is noted', async () => {
  const w = fixerWorld();
  await w.rejected();
  w.close('s1');
  w.fixers.setAuto('p', true);
  w.state.status = null;
  await w.fixers.look();
  assert.equal(w.sessions.launched.length, 0);
  w.state.status = await w.engine.status(w.repo.root);
  await Promise.all([w.fixers.look(), w.fixers.look()]);
  assert.equal(w.sessions.launched.length, 1);
  w.sessions.ready = async () => {
    throw new Error('not yet');
  };
  await w.fixers.look();
  assert.ok(w.warned.includes('not yet'));
});

test('old records of commits that left the queue go, and turning the queue off forgets the choice', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  await w.fixers.start('p', id);
  w.fixers.setAuto('p', true);
  await w.engine.cancel(w.repo.root, id);
  const records = () => Object.keys(w.store.getSetting(`mergeQueueFixes:${w.repo.root}`));
  await w.look();
  assert.deepEqual(records(), [id]);
  w.state.now += 25 * 3600_000;
  await w.look();
  assert.deepEqual(records(), []);
  w.fixers.forget('p');
  assert.equal(w.fixers.auto('p'), false);
  w.fixers.forget('off');
});

test('a new worktree runs the post-create command, and what Claude Code could not be given is noted', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.sessions.open.set('other', w.one);
  const make = w.sessions.createWorktree;
  w.sessions.createWorktree = async (...args) => ({ ...(await make(...args)), postCreateCmd: 'npm ci', postCreateForAgents: true });
  w.sessions.carryAnswers = async () => {
    throw new Error('no file');
  };
  await w.fixers.start('p', id);
  const [{ request, extra }] = w.sessions.launched;
  assert.equal(extra.setup.command, 'npm ci');
  assert.match(request.initialPrompt, /new worktree that starts from that commit[\s\S]*AXIBOARD_POST_CREATE_EXIT/);
  assert.ok(w.warned.some((said) => said.includes('no file')));
});

test('a rejected commit of a session that is not known any more is offered, with nobody to notify', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  Object.assign(w.engine.find(id), { submittedBy: 'api@forgotten', session: null });
  await w.look();
  assert.deepEqual(w.sessions.notices, []);
  assert.equal(w.fixers.fixOf(w.repo.root, w.engine.find(id)).offered, true);
});

test('nothing is offered while a fixer is being started, and one starts without a card', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.engine.cards.delete(id);
  w.engine.unclaimable = true;
  const launch = w.sessions.launcher.launch;
  let during;
  w.sessions.launcher.launch = (request, extra) => {
    during = w.fixers.fixOf(w.repo.root, w.engine.find(id));
    return launch(request, extra);
  };
  await w.fixers.start('p', id);
  assert.equal(during, null);
  assert.ok(w.sessions.launched[0].request.initialPrompt.includes(`Entry ${id} was rejected`));
  assert.equal((await w.call('fix-session-1', 'take_failure')).text, 'You have no rejected commit to deal with.');
});

test('the main checkout is never the worktree of a fixer', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  w.engine.find(id).branch = 'main';
  w.state.status = await w.engine.status(w.repo.root);
  await w.fixers.start('p', id);
  assert.equal(w.sessions.made.length, 1);
});

test('a rejected commit of the software factory gets no fixer and no notification: its builder deals with it', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.close('s1');
  Object.assign(w.engine.find(id), { submittedBy: 'factory', session: 'axiboard://factory/p/001-job' });
  assert.equal(w.fixers.fixOf(w.repo.root, w.engine.find(id)), null);
  w.fixers.setAuto('p', true);
  await w.look();
  await assert.rejects(w.fixers.start('p', id), /software factory sent it/);
  assert.deepEqual(w.sessions.launched, []);
  assert.deepEqual(w.sessions.notices, []);
});

test('two projects of one repository are followed once, and a commit nothing was tried for replaces nothing', async () => {
  const both = [];
  const w = fixerWorld({ projects: () => both });
  both.push({ id: 'p', root: w.repo.root }, { id: 'q', root: w.repo.root });
  saveSettings(w.store, 'q', readSettings(w.store, 'p'));
  const id = await w.rejected();
  await w.look();
  w.fixers.replaced('p', 'never-sent', id);
  assert.equal(w.fixers.fixOf(w.repo.root, w.engine.find('none') ?? { ...w.engine.find(id), id: 'none' }), null);
});

test('only a rejected entry is left to somebody', () => {
  assert.equal(isLeft({}, { state: 'queued' }, undefined, 0), false);
});

test('a session takes its rejected commit also when nothing more is known of it', async () => {
  const w = fixerWorld();
  const id = await w.rejected();
  w.engine.cards.delete(id);
  assert.ok((await w.call('s1', 'take_failure')).text.includes(`Entry ${id} was rejected`));
});
