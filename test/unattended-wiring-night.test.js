// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// app/unattended-wiring.ts, the night shift as the app runs it: the repositories of a project, what holds a start before
// its worktree is made, what a finished session left on its branch (real git) and what is taken away when it did not start.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { world, outside, folder, home, NOW, TICK_MS, FactoryStore } = require('../testing/unattended-wiring-world');
const paths = require('../testing/paths');

const { run } = require(paths.file('git-exec'));

const HOUR = 3_600_000;

before(() => {
  fs.writeFileSync(path.join(home, 'gitconfig'), '[user]\n name = T\n email = t@example.invalid\n[commit]\n gpgsign = false\n');
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'), GIT_CONFIG_SYSTEM: path.join(home, 'none') });
});

const git = (dir, ...args) => run(args, dir);

const agent = (more) => ({ id: 'a', name: 'Fixer', cli: 'claude', claudeConfigDir: '', approved: true, status: 'active', ...more });

/** A project whose folder is a repository with a todo open. */
function handing(t, { root = folder('.git') } = {}) {
  const h = world(t);
  h.root = root;
  h.projects = [{ id: 'p', name: 'Fernwood Shop', root }];
  h.profiles.a = agent();
  h.plan = { ok: true, phases: [], todos: [{ id: 't1', text: 'Tidy the cart' }] };
  h.hand = (more) => h.invoke('hand-over-tonight', { projectId: 'p', profileId: 'a', entryIds: ['t1'], startAt: NOW, until: NOW + 8 * HOUR, parallel: 1, ...more });
  h.item = () => h.db.prepare('SELECT * FROM agent_night_items').get();
  return h;
}

test("a project's repositories are its folder when it is one, the attached ones and those inside them, not its worktrees", async (t) => {
  const h = handing(t, { root: folder() });
  const attached = folder('.hg');
  const holder = folder('nested/.git');
  const tree = folder('.git');
  h.folders = [
    { projectId: 'p', path: attached },
    { projectId: 'p', path: holder },
    { projectId: 'p', path: attached },
    { projectId: 'p', path: tree, mode: 'worktree' },
  ];
  const { repositories, entries } = await h.invoke('get-hand-over-choices', 'p');
  assert.deepEqual(
    repositories.map((one) => one.path),
    [attached, path.join(holder, 'nested')],
  );
  assert.equal(repositories[1].name, 'nested');
  assert.equal(entries.length, 1);
  assert.match((await h.invoke('get-hand-over-choices', 'gone')).error, /no repository/);
});

test('what the factory marked or has a job on cannot be handed over', async (t) => {
  const h = handing(t);
  h.plan = { ok: true, phases: [], todos: ['a', 'b', 'c'].map((id) => ({ id, text: id })) };
  const store = new FactoryStore(h.db);
  store.setMark('p', 'todo:a', true);
  store.saveJob({ projectId: 'p', id: 'j', seq: 1, stage: 'merged', item: { title: 'b', source: 'todo', id: 'b' }, updatedAt: 'n' });
  const { entries, repositories } = await h.invoke('get-hand-over-choices', 'p');
  assert.deepEqual(
    entries.map((entry) => !!entry.taken),
    [true, true, false],
  );
  assert.deepEqual(
    repositories.map((one) => one.path),
    [h.root],
  );
});

test('at its time an item gets a worktree and a session of the agent, and the window is told', async (t) => {
  const h = handing(t);
  assert.deepEqual(await h.hand(), { ok: true, queued: 1 });
  await h.tick(() => h.item().sessionId);
  assert.equal(h.item().status, 'running');
  assert.match(h.item().branch, /^night\/tidy-the-cart-/);
  assert.equal(h.worktrees[0][1].repoPath, h.root);
  const [spec] = h.launched[0];
  assert.deepEqual([spec.mode, spec.projectId, spec.runtime, spec.options.agentProfileId], ['new', 'p', 'claude', 'a']);
  assert.ok(h.emitted.includes('unattended-changed'));
});

test('what holds a start is read before a worktree is made: the week of the agent, the reserve, the preflight', async (t) => {
  const h = handing(t);
  await h.hand();
  h.db.prepare("INSERT INTO agent_profile_limits VALUES ('a', 1)").run();
  h.db.prepare("INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, startedAt) VALUES ('s', 'a', 'Fixer', 1, 'started', 'n')").run();
  h.db.prepare("INSERT INTO activity_usage VALUES ('s', '2027-01-04', 5, 0, 0, 0)").run();
  await h.tick(() => h.item().detail);
  assert.match(h.item().detail, /tokens this week/);
  h.db.prepare('DELETE FROM agent_profile_limits').run();
  h.settings.set('unattended', { reserveDay: 5, reserveNight: 5 });
  await h.tick(() => h.item().detail.startsWith('Quota'));
  h.settings.delete('unattended');
  h.refusal = 'Claude Code is not installed.';
  await h.tick(() => h.item().detail === 'Claude Code is not installed.');
  assert.deepEqual([h.item().status, h.worktrees, h.launched], ['queued', [], []]);
});

test('a start that fails takes its worktree away; one that cannot be taken away is named to the user', async (t) => {
  for (const [removal, kept] of [
    [{}, null],
    [{ error: 'It has changes.' }, 'It has changes.'],
    [{ branchError: 'Not merged.' }, 'Not merged.'],
    [new Error('git broke'), 'git broke'],
  ]) {
    const h = handing(t);
    outside.removal = removal;
    h.launch = () => ({ error: 'No terminal.' });
    await h.hand();
    await h.tick(() => h.notices.length);
    const expected = kept ? `No terminal. Its worktree ${path.join(h.root, 'wt')} was kept: ${kept}` : 'No terminal.';
    assert.deepEqual([h.item().status, h.item().detail], ['failed', expected]);
    assert.deepEqual(outside.removed[0], ['p', path.join(h.root, 'wt'), { force: true, deleteBranch: true, forceDeleteBranch: true }]);
    assert.deepEqual([h.notices[0][1].title, h.notices[0][1].body], ['A handed over task stopped', `Tidy the cart: ${expected}`]);
    h.quit();
    t.mock.timers.reset();
  }
});

test('a worktree the app cannot describe fails the item and launches nothing; two failures make one notification', async (t) => {
  const h = handing(t);
  h.plan.todos.push({ id: 't2', text: 'Another' });
  h.worktree = () => 'done';
  await h.hand({ entryIds: ['t1', 't2'], parallel: 2 });
  await h.tick(() => h.notices.length);
  assert.equal(h.notices[0][1].title, '2 handed over tasks stopped');
  assert.deepEqual(h.launched, []);
});

test('a worktree refused with a reason says it', async (t) => {
  const h = handing(t);
  h.worktree = () => ({ error: 'The branch exists.' });
  await h.hand();
  await h.tick(() => h.notices.length);
  assert.equal(h.item().detail, 'The branch exists.');
});

/** An item whose session has been running, in a repository with commits, ready to be looked at again. */
async function started(t, { commit = true, state = {} } = {}) {
  const repository = folder();
  await git(repository, 'init', '-q', '-b', 'main');
  await git(repository, 'commit', '-q', '--allow-empty', '-m', 'first');
  const h = handing(t, { root: repository });
  h.active.set('new-session', { _cliBusy: false, ...state });
  await h.hand();
  await h.tick(() => h.item().sessionId);
  await git(repository, 'checkout', '-q', '-b', h.item().branch);
  if (commit) await git(repository, 'commit', '-q', '--allow-empty', '-m', 'work');
  await git(repository, 'checkout', '-q', 'main');
  t.mock.timers.setTime(NOW + HOUR);
  return h;
}

test('a finished session with commits of its own is a branch to review; with none it failed', async (t) => {
  const h = await started(t);
  await h.tick(() => h.item().status !== 'running');
  assert.deepEqual([h.item().status, h.item().detail], ['review', '']);
  h.quit();
  t.mock.timers.reset();
  const empty = await started(t, { commit: false });
  await empty.tick(() => empty.item().status !== 'running');
  assert.equal(empty.item().status, 'failed');
});

test('a full limit is said on what it cut, by the 5 hours or by the week; a usage that cannot be read is not', async (t) => {
  for (const [usage, isFull] of [
    [{ five_hour: { utilization: 100 } }, true],
    [{ seven_day: { utilization: 100 } }, true],
    [{}, false],
  ]) {
    const h = await started(t);
    h.accounts.p = `acc-${isFull}-${Object.keys(usage)[0]}`;
    outside.claudeUsage = usage;
    await h.tick(() => h.item().status !== 'running');
    assert.equal(/usage limit/.test(h.item().detail), isFull, JSON.stringify(usage));
    h.quit();
    t.mock.timers.reset();
  }
});

test('when git cannot say what is on the branch, the branch is left to review', async (t) => {
  const h = await started(t);
  h.db.prepare('UPDATE agent_night_items SET repository = ?').run(folder());
  await h.tick(() => h.item().status !== 'running');
  assert.equal(h.item().status, 'review');
  h.quit();
  t.mock.timers.reset();
  const none = await started(t);
  none.db.prepare('UPDATE agent_night_items SET branch = NULL').run();
  await none.tick(() => none.item().status !== 'running');
  assert.equal(none.item().status, 'review');
});

test('a session that has not begun its first turn is still working for half an hour', async (t) => {
  const h = handing(t);
  h.active.set('new-session', {});
  await h.hand();
  await h.tick(() => h.item().sessionId);
  t.mock.timers.setTime(NOW + HOUR / 4);
  await h.tick();
  assert.equal(h.item().status, 'running');
  t.mock.timers.setTime(NOW + HOUR);
  await h.tick(() => h.item().status !== 'running');
  assert.equal(h.item().status, 'review', 'nothing says what is on a branch that was never made');
});

test('an item whose session is not one of the queue any more is judged as idle', async (t) => {
  const h = handing(t);
  h.active.set('new-session', {});
  await h.hand();
  await h.tick(() => h.item().sessionId);
  t.mock.timers.setTime(NOW + 10 * TICK_MS);
  h.db.prepare('UPDATE agent_night_items SET startedAt = NULL').run();
  await h.tick(() => h.item().status !== 'running');
  assert.notEqual(h.item().status, 'running');
});

test('an agent deleted around a start or a run: nothing starts for it, and what it ran is still judged', async (t) => {
  const h = handing(t);
  await h.hand();
  delete h.profiles.a;
  await h.tick(() => h.notices.length);
  assert.deepEqual([h.item().detail, h.worktrees], ['The agent was deleted.', []]);
  h.quit();
  t.mock.timers.reset();
  const ran = await started(t);
  delete ran.profiles.a;
  await ran.tick(() => ran.item().status !== 'running');
  assert.equal(ran.item().status, 'review');
});
