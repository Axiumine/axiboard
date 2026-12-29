// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees view's other answers: what is missing, empty, plural or gone while something is open over the list.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keys, listing, MAIN, worktree, worktreeRepo, type Opened } from './git-fixtures';
import { at, BRANCHES, repositories, sent, view } from './worktrees-fixtures';

const DAY = 86_400_000;
const FEAT_PATH = '/work/app.worktrees/feat';

/** The listing as the computer could send it, whatever the types say it sends. */
const listingWith = (settings: Record<string, unknown>): unknown => {
  const found = listing(repositories);
  return { ...found, settings: { ...found.settings, ...settings } };
};

/** What the computer says once it has changed on its own. */
async function changed(opened: Opened, repos: Parameters<typeof listing>[0]): Promise<string> {
  opened.link.answer('get-project-worktrees', listing(repos));
  await opened.run(() => opened.link.emit('projects-changed'));
  return opened.see();
}

test('a row says how far behind it is, when it was last worked on and when it was made', async () => {
  const old = worktree('/work/app.worktrees/old', 'old', { behind: 3, locked: true, lastCommit: { hash: 'h', time: Date.now() - 2 * DAY, subject: 's' }, created: Date.now() - 30 * DAY });
  const repos = [worktreeRepo([MAIN, old])];
  const worked = await view({ 'get-project-worktrees': listing(repos) });
  assert.match(await worked.see(), /↓3 · \S+/);
  assert.doesNotMatch(await worked.see(), /created /);
  await at(worked, 2);
  // Locked with no reason given: it can still be unlocked.
  assert.match(await keys(worked, '.'), /Unlock/);
  await worked.destroy();
  const made = await view({ 'get-project-worktrees': listing(repos, { sortOrder: 'createdDesc' }) });
  assert.match(await made.see(), /created \S+/);
  await made.destroy();
});

test('a repository git could not list has no count of worktrees, and settings with none to show', async () => {
  const opened = await view({ 'get-project-worktrees': { ...listing([]), repositories: [{ ...worktreeRepo([]), error: 'bad config', worktrees: undefined }] } });
  assert.match(await opened.see(), /bad config/);
  assert.match(await keys(opened, 'e'), /feature\/example goes to/);
  await keys(opened, 'escape');
  await opened.destroy();
});

test('an empty list offers nothing', async () => {
  const opened = await view({ 'get-project-worktrees': listing([]) });
  const before = await opened.see();
  assert.match(before, /No worktrees/);
  assert.equal(await keys(opened, '.', 'n', 'a', 'p', 'd'), before);
  await opened.destroy();
});

test('with no project the view asks nothing of the repositories', async () => {
  const opened = await view({}, { target: {} });
  assert.match(await opened.see(), /Choose a project/);
  assert.equal(opened.link.callsOf('get-project-worktrees').length, 0);
  assert.equal(opened.link.callsOf('get-project-vcs').length, 0);
  await opened.destroy();
});

test('the main worktree shows in History at its own folder, and Return offers what a worktree can do', async () => {
  const opened = await view();
  await at(opened, 2);
  assert.match(await keys(opened, 'return'), /Actions/);
  await keys(opened, 'escape');
  await at(opened, 1);
  await keys(opened, '.');
  await opened.type('Show in History');
  await keys(opened, 'return');
  assert.equal(opened.place().viewId, 'git.graph');
  assert.equal(opened.place().target.folder, '/work/app');
  await opened.destroy();
});

test('an answer that is none, a move that names no folder and a repair that did something', async () => {
  const opened = await view({ 'worktree-attach': null, 'worktree-move': { ok: true } });
  await at(opened, 2);
  assert.match(await keys(opened, 'a'), /No answer from the computer/);
  await keys(opened, 'v');
  await opened.type('-moved');
  assert.match(await keys(opened, 'return'), /Moved feat to ~\/app\.worktrees\/feat-moved/);
  await at(opened, 0);
  await keys(opened, '.');
  await opened.type('Repair all');
  assert.match(await keys(opened, 'return'), /Repaired/);
  await opened.destroy();
});

test('pruning says how many records and folders there are', async () => {
  const record = (name: string) => ({ path: `/work/${name}`, branch: name, reason: 'gitdir gone' });
  const two = await view({ 'worktree-prune-preview': { ok: true, worktrees: [record('a'), record('b')], staleFolders: [record('a'), record('b')] } });
  const many = await keys(two, 'p');
  assert.match(many, /these worktrees/);
  assert.match(many, /2 project folders no longer exist/);
  assert.match(many, /Prune and detach them/);
  await keys(two, 'escape');
  await two.destroy();
  const one = await view({ 'worktree-prune-preview': { ok: true, worktrees: [record('a')], staleFolders: [] } });
  const single = await keys(one, 'p');
  assert.match(single, /this worktree,/);
  assert.doesNotMatch(single, /Only prune|no longer exist/);
  await keys(one, 'escape');
  await one.destroy();
});

test('ticked worktrees that are gone are not removed', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, 'space');
  opened.link.answer('get-project-worktrees', listing([worktreeRepo([MAIN])]));
  assert.doesNotMatch(await keys(opened, 'r', 'd'), /Remove 1 worktree\?/);
  assert.equal(opened.link.callsOf('worktree-remove').length, 0);
  await opened.destroy();
});

test('what opens over the list goes when what it was about is gone', async () => {
  const removing = await view();
  await at(removing, 2);
  assert.match(await keys(removing, 'd'), /Remove the worktree feat\?/);
  assert.doesNotMatch(await changed(removing, [worktreeRepo([MAIN])]), /Remove the worktree/);
  await removing.destroy();
  const making = await view();
  assert.match(await keys(making, 'n'), /New worktree in app/);
  assert.doesNotMatch(await changed(making, []), /New worktree in app/);
  await making.destroy();
});

test('a removal names every session that loses its folder, and a detached one has no branch to delete', async () => {
  const detached = worktree('/work/app.worktrees/det', '', { detached: true });
  const sessions = ['Fix it', 'Try it'].map((name, i) => ({ sessionId: `s${i}`, projectPath: FEAT_PATH, name }));
  const two = await view({
    'get-projects': [{ folder: 'app', projectPath: '/work/app', sessions }],
    'get-session-states': sessions.map(({ sessionId }) => ({ sessionId, busy: true })),
  });
  await at(two, 2);
  assert.match(await keys(two, 'd'), /2 running sessions here will lose their folder/);
  await keys(two, 'escape');
  await two.destroy();
  const bare = await view({ 'get-project-worktrees': listing([worktreeRepo([MAIN, detached])]) });
  await at(bare, 2);
  assert.doesNotMatch(await keys(bare, 'd'), /Also delete the branch/);
  await keys(bare, 'escape');
  await bare.destroy();
});

test('a second yes while removing does nothing, and an unmerged branch needs no reason to be asked about', async () => {
  const waiting = await view({ 'worktree-remove': () => new Promise(() => {}) });
  await at(waiting, 2);
  const busy = await keys(waiting, 'd', 'space', 'ctrl+s', 'ctrl+s');
  assert.match(busy, /Removing…/);
  assert.equal(waiting.link.callsOf('worktree-remove').length, 1);
  await waiting.destroy();
  const unmerged = await view({ 'worktree-remove': { ok: true, unmerged: true, branch: 'feat' } });
  await at(unmerged, 2);
  assert.match(await keys(unmerged, 'd', 'space', 'ctrl+s'), /Delete feat anyway\?/);
  await keys(unmerged, 'n');
  await unmerged.destroy();
});

test('a merged one that is not removed with no reason says failed; with no branches there is no base to pick', async () => {
  const opened = await view({ 'worktree-remove': {} });
  await keys(opened, '.', 'down', 'return', 'space', 'return', 'y');
  assert.match(await opened.see(), /feat: failed/);
  await opened.destroy();
  const failed = await view({ 'list-worktree-branches': { error: 'cannot' } });
  await keys(failed, '.', 'down', 'return', 'b', 'escape');
  assert.match(await failed.see(), /cannot/);
  await failed.destroy();
});

test('settings the form does not know are saved as none, and a refusal with no words is still said', async () => {
  const opened = await view({ 'get-project-worktrees': listingWith({ startAfterCreate: 'vim', pathTemplate: '' }), 'set-worktree-settings': {} });
  assert.match(await keys(opened, 'e'), /feature\/example goes to \S*feature-example/);
  assert.match(await keys(opened, 'ctrl+s'), /Could not save the worktree settings/);
  assert.match(JSON.stringify(sent(opened, 'set-worktree-settings')[0]), /"startAfterCreate":"none"/);
  await opened.destroy();
});

test('branches that are all checked out, and a computer that names no remote ones', async () => {
  const opened = await view({ 'list-worktree-branches': { local: BRANCHES.local.slice(0, 1), remote: [], checkedOut: { main: '/work/app' }, defaultBranch: 'main', mainBranch: 'main' } });
  // The only branch is checked out: there is none to pick, and the field says where it is.
  assert.match(await keys(opened, 'n', 'right'), /main \(in app\)/);
  assert.match(await keys(opened, 'right'), /Local branch/);
  await keys(opened, 'escape');
  assert.equal(opened.link.callsOf('worktree-create').length, 0);
  await opened.destroy();
});

test('Mercurial has no remote branches to check out', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } });
  await keys(opened, 'n');
  for (let turn = 0; turn < 4; turn += 1) assert.doesNotMatch(await keys(opened, 'right'), /Remote branch/);
  await keys(opened, 'escape');
  await opened.destroy();
});

test('a worktree not made, a command that fails with no words and nothing to open after it', async () => {
  const refused = await view({ 'worktree-create': {} });
  await keys(refused, 'n', 'down');
  await refused.type('x');
  assert.match(await keys(refused, 'ctrl+s'), /Could not create the worktree/);
  await refused.destroy();
  const made = await view({ 'get-project-worktrees': listing(repositories, { postCreateCmd: 'npm ci' }), 'worktree-run-post-create': {} });
  await keys(made, 'n');
  await made.run(() => sleep(200));
  await keys(made, 'down');
  await made.type('made');
  assert.match(await keys(made, 'ctrl+s'), /the post-create command failed/);
  assert.equal(made.link.callsOf('launch-session').length, 0);
  await made.destroy();
});
