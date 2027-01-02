// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees list: what it shows, filters and sorts, and what each row offers.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keys, listing, worktreeRepo } from './git-fixtures';
import { at, sent, view, repositories } from './worktrees-fixtures';

const FEAT_PATH = '/work/app.worktrees/feat';

test('lists every worktree with its badges, state and running sessions', async () => {
  const opened = await view({}, { width: 160 });
  const screen = await opened.see();
  assert.match(screen, /1 repository · 5 worktrees/);
  assert.match(screen, /feat.*↑2 · uncommitted changes · 1 running/);
  assert.match(screen, /\[Locked\]/);
  assert.match(screen, /\[Missing\]/);
  await opened.destroy();
});

test('filters and sorts, and keeps the order in the settings', async () => {
  const opened = await view();
  await keys(opened, 'f', 'down', 'return');
  assert.match(await opened.see(), /filtered: changes/);
  assert.doesNotMatch(await opened.see(), /held/);
  await keys(opened, 'f', 'escape', 's', 'down', 'return');
  assert.deepEqual(sent(opened, 'set-worktree-settings'), [{ sortOrder: 'modifiedDesc' }]);
  await keys(opened, 's', 'escape', 'r');
  assert.ok(opened.link.callsOf('get-project-worktrees').length > 2);
  await opened.destroy();
});

test('closes and opens a repository', async () => {
  const opened = await view();
  await keys(opened, 'return');
  assert.deepEqual(sent(opened, 'set-worktree-settings'), [{ collapsedGroups: ['/work/app/.git'] }]);
  await opened.destroy();
  const closed = await view({ 'get-project-worktrees': listing(repositories, { collapsedGroups: ['/work/app/.git'] }) });
  assert.match(await closed.see(), /▸ app/);
  await closed.destroy();
});

test('says why the worktrees cannot be read, and shows a repository git could not list', async () => {
  const failed = await view({ 'get-project-worktrees': { error: 'no git' } });
  assert.match(await failed.see(), /no git/);
  await failed.destroy();
  const broken = await view({ 'get-project-worktrees': listing([worktreeRepo([], { error: 'bad config' })]) });
  assert.match(await broken.see(), /bad config/);
  await keys(broken, '.', 'escape', 'd', 'space', 'c', 'o', 'a', 'l', 'v');
  assert.match(await broken.see(), /bad config/);
  await broken.destroy();
});

test('copies a path, opens the running session and starts a new one', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, 'y', '.', 'return');
  assert.deepEqual(opened.place(), { viewId: 'terminal.live', target: { projectId: opened.place().target.projectId, sessionId: 's1' } });
  await keys(opened, 'o', 'return');
  assert.match(JSON.stringify(opened.link.callsOf('launch-session')[0]?.[0]), /"runtime":"claude"/);
  assert.equal(opened.place().target.sessionId, 's2');
  await keys(opened, 'o', 'down', 'return');
  assert.match(JSON.stringify(opened.link.callsOf('launch-session')[1]?.[0]), /"runtime":"terminal"/);
  await keys(opened, 'o', 'escape');
  assert.equal(opened.link.callsOf('launch-session').length, 2);
  await opened.destroy();
});

test('a session that does not start is said, and Claude is offered when none is listed', async () => {
  const opened = await view({ 'get-harnesses': () => Promise.reject(new Error('x')), 'get-effective-settings': () => Promise.reject(new Error('y')), 'launch-session': { ok: true } });
  await at(opened, 2);
  assert.match(await keys(opened, 'o', 'return'), /Could not start the session/);
  await opened.destroy();
});

test('attaches, detaches, and asks before the main one leaves', async () => {
  const opened = await view();
  await at(opened, 2);
  assert.match(await keys(opened, 'a'), /Attached feat to the project/);
  await at(opened, 5);
  assert.match(await keys(opened, 'a'), /Detached in; the folder stays/);
  await at(opened, 1);
  assert.match(await keys(opened, 'a'), /Detach app from the project\?/);
  await keys(opened, 'n');
  assert.equal(opened.link.callsOf('worktree-detach').length, 1);
  await keys(opened, 'a', 'y');
  assert.equal(opened.link.callsOf('worktree-detach').length, 2);
  await opened.destroy();
});

test('locks with a reason and unlocks', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, 'l', 'escape', 'l');
  await opened.type('usb');
  assert.match(await keys(opened, 'return'), /Locked feat/);
  assert.deepEqual(sent(opened, 'worktree-lock'), [FEAT_PATH, 'usb']);
  await at(opened, 3);
  assert.match(await keys(opened, 'l'), /Unlocked held/);
  await opened.destroy();
});

test('moves a worktree to another folder, not a locked one', async () => {
  const opened = await view();
  await at(opened, 3);
  assert.match(await keys(opened, 'v'), /Unlock it first/);
  await at(opened, 2);
  assert.match(await keys(opened, 'v', 'return'), /Choose a different folder/);
  await keys(opened, 'v', 'escape', 'v');
  await opened.type('-moved');
  assert.match(await keys(opened, 'return'), /Moved feat to ~\/elsewhere/);
  await opened.destroy();
});

test('repairs one, all, or a folder moved by hand', async () => {
  const opened = await view({ 'worktree-repair': { ok: true } });
  await at(opened, 2);
  await keys(opened, '.');
  await opened.type('Repair');
  await keys(opened, 'return');
  assert.deepEqual(sent(opened, 'worktree-repair'), ['/work/app', [FEAT_PATH]]);
  await at(opened, 0);
  await keys(opened, '.', 'down', 'down', 'down', 'return');
  assert.match(await opened.see(), /Nothing to repair/);
  await keys(opened, '.', 'down', 'down', 'down', 'down', 'return', 'escape', '.', 'down', 'down', 'down', 'down', 'return');
  await opened.type('relative');
  assert.match(await keys(opened, 'return'), /Write the full path/);
  await keys(opened, '.', 'down', 'down', 'down', 'down', 'return');
  await opened.type('/work/there');
  await keys(opened, 'return');
  assert.deepEqual(sent(opened, 'worktree-repair'), ['/work/app', ['/work/there']]);
  await opened.destroy();
});

test('prunes after showing what goes', async () => {
  const opened = await view();
  assert.match(await keys(opened, 'p'), /Prune app\?/);
  assert.match(await keys(opened, 'return'), /5 worktrees/);
  assert.equal(opened.link.callsOf('worktree-prune').length, 0);
  await keys(opened, 'p', 'up', 'up', 'return');
  assert.deepEqual(sent(opened, 'worktree-prune'), ['/work/app', { detachStale: true }]);
  await keys(opened, 'p', 'up', 'return');
  assert.deepEqual(sent(opened, 'worktree-prune'), ['/work/app', { detachStale: false }]);
  await opened.destroy();
});

test('nothing to prune, and a check that fails', async () => {
  const none = await view({ 'worktree-prune-preview': { ok: true, worktrees: [], staleFolders: [] } });
  assert.match(await keys(none, 'p'), /Nothing to prune in app/);
  await none.destroy();
  const failed = await view({ 'worktree-prune-preview': { ok: false } });
  assert.match(await keys(failed, 'p'), /Could not check what to prune/);
  await failed.destroy();
  const only = await view({ 'worktree-prune-preview': { ok: true, worktrees: [], staleFolders: [{ path: '/work/x', branch: 'x' }] } });
  assert.match(await keys(only, 'p'), /Git has nothing to prune/);
  await keys(only, 'escape');
  await only.destroy();
});

test('a refused action says why, with what the command printed', async () => {
  const opened = await view({ 'worktree-attach': { ok: false, output: 'linking 10%\rline of output' }, 'worktree-lock': () => Promise.reject(new Error('lost')) });
  await at(opened, 2);
  const screen = await keys(opened, 'a');
  assert.match(screen, /That did not work/);
  assert.match(screen, /line of output/);
  // What the command's progress line wrote over is gone, as a terminal would leave it.
  assert.doesNotMatch(screen, /linking/);
  assert.match(await keys(opened, 'l', 'return'), /lost/);
  await opened.destroy();
});

test('shows a worktree in Changes and History only when it is attached', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, '.');
  await opened.type('Show its changes');
  assert.match(await keys(opened, 'return'), /Attach this worktree/);
  await at(opened, 5);
  await keys(opened, '.');
  await opened.type('Show in History');
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'git.graph');
  assert.equal(opened.place().target.folder, '/links/in');
  await opened.destroy();
});

test('goes to the environment files of the project', async () => {
  const opened = await view();
  await keys(opened, '.');
  await opened.type('Environment');
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'files.env');
  await opened.destroy();
});

test('a project of Mercurial and Git goes from one to the other', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: true, hg: true } });
  await keys(opened, 'm');
  assert.match(String(opened.link.callsOf('get-project-worktrees').at(-1)?.[0]), /^hg:/);
  await opened.destroy();
});

test('reads who runs where again when sessions change', async () => {
  const opened = await view({ 'get-session-states': null }, { missing: ['get-project-vcs'] });
  const before = opened.link.callsOf('get-projects').length;
  await opened.run(() => opened.link.emit('process-exited'));
  await opened.see();
  assert.equal(opened.link.callsOf('get-projects').length, before + 1);
  await opened.destroy();
});

test('another view asks for the merged ones', async () => {
  const opened = await view({}, { target: { projectId: 'asked', folder: '/work/app', focusOn: { merged: '1' } } });
  assert.match(await opened.see(), /Remove merged worktrees in app/);
  await keys(opened, 'escape', 'r');
  assert.doesNotMatch(await opened.see(), /Remove merged worktrees/);
  await opened.destroy();
  const elsewhere = await view({ 'get-project-worktrees': listing([]) }, { target: { projectId: 'asked-none', focusOn: { merged: '1' } } });
  assert.doesNotMatch(await elsewhere.see(), /Remove merged worktrees/);
  await elsewhere.destroy();
});

test('opens the tasks of a worktree, attached or not', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, '.');
  await opened.type('Tasks');
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'tasks.list');
  assert.equal(opened.place().target.folder, FEAT_PATH);
  await opened.destroy();
});
