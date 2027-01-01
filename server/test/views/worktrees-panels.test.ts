// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What opens over the Worktrees list: a removal, several, the merged ones, a new worktree, its changes, the settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { keptStart } from '../../src/views/sessions/start-again';
import { keys, listing, MAIN, worktree, worktreeRepo, type Opened } from './git-fixtures';
import { at, repositories, sent, view } from './worktrees-fixtures';

const remove = async (opened: Opened, row: number): Promise<string> => {
  await at(opened, row);
  return keys(opened, 'd');
};

test('removes a worktree after saying what goes with it', async () => {
  const opened = await view({ 'get-project-worktrees': listing(repositories, { preRemoveCmd: 'make clean' }) });
  const panel = await remove(opened, 2);
  assert.match(panel, /Remove the worktree feat\?/);
  assert.match(panel, /1 running session here will lose its folder/);
  assert.match(panel, /Fix it/);
  assert.match(panel, /make clean/);
  assert.match(await keys(opened, 'ctrl+s'), /Discard its uncommitted changes/);
  await keys(opened, 'space', 'ctrl+s');
  assert.match(await opened.see(), /Removed feat and the branch feat/);
  assert.deepEqual(sent(opened, 'worktree-remove'), ['/work/app.worktrees/feat', { unlock: false, force: true, deleteBranch: false }]);
  await opened.destroy();
});

test('says why a removal did not happen, and leaves on escape', async () => {
  let asked = 0;
  const opened = await view({ 'worktree-remove': () => (++asked === 1 ? { dirty: true } : { error: 'The pre-remove command failed', output: 'no target' }) });
  await remove(opened, 1 + 2);
  await keys(opened, 'ctrl+s');
  assert.equal(opened.link.callsOf('worktree-remove').length, 0);
  await keys(opened, 'space');
  assert.match(await keys(opened, 'ctrl+s'), /uncommitted changes/);
  assert.match(await keys(opened, 'ctrl+s'), /no target/);
  assert.doesNotMatch(await keys(opened, 'escape'), /Remove the worktree/);
  await opened.destroy();
});

test('a branch not merged is asked about once the worktree is gone', async () => {
  const opened = await view({ 'worktree-remove': { ok: true, unmerged: true, branch: 'gone', branchError: 'not merged\nmore' } });
  assert.match(await remove(opened, 4), /folder is already gone/);
  assert.match(await keys(opened, 'ctrl+s'), /Delete gone anyway\?/);
  await keys(opened, 'y');
  assert.deepEqual(sent(opened, 'worktree-delete-branch'), ['/work/app', 'gone', { force: true }]);
  await remove(opened, 4);
  await keys(opened, 'ctrl+s', 'n');
  assert.equal(opened.link.callsOf('worktree-delete-branch').length, 1);
  await opened.destroy();
});

test('a branch that stays for another reason is said', async () => {
  const opened = await view({ 'worktree-remove': { ok: true, branchError: 'checked out' } });
  await remove(opened, 5);
  assert.match(await keys(opened, 'ctrl+s'), /the branch stays: checked out/);
  await opened.destroy();
});

test('removes several ticked worktrees, and unticks', async () => {
  const opened = await view({ 'get-project-worktrees': listing(repositories, { preRemoveCmd: 'make clean' }) });
  await at(opened, 1);
  await keys(opened, 'space');
  await at(opened, 2);
  await keys(opened, 'space');
  await at(opened, 3);
  await keys(opened, 'space');
  assert.match(await opened.see(), /\[x\] feat/);
  assert.match(await keys(opened, 'd'), /Remove 2 worktrees\?/);
  // The picker starts on keeping them, and the yes on No.
  await keys(opened, 'escape', 'd', 'return');
  const asked = await keys(opened, 'd', 'down', 'down', 'down', 'return');
  assert.match(asked, /app · feat/);
  assert.match(asked, /Uncommitted changes are lost/);
  assert.match(asked, /Runs make clean in each first/);
  await keys(opened, 'return');
  assert.equal(opened.link.callsOf('worktree-remove').length, 0);
  await keys(opened, 'd', 'down', 'down', 'down', 'return', 'y');
  assert.equal(opened.link.callsOf('worktree-remove').length, 2);
  assert.match(await opened.see(), /Removed 2 of 2 worktrees/);
  await at(opened, 2);
  await keys(opened, 'space', 'escape');
  assert.doesNotMatch(await opened.see(), /\[x\]/);
  await keys(opened, 'space', 'd', 'down', 'return', 'y');
  assert.match(await opened.see(), /kept, uncommitted changes/);
  assert.match(await keys(opened, 'space', 'd', 'down', 'down', 'return'), /Their branches are deleted too/);
  await keys(opened, 'n');
  await opened.destroy();
});

test('a worktree with nothing to lose is named alone, and every outcome shows', async () => {
  const clean = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((name) => worktree(`/work/app.worktrees/${name}`, name));
  const opened = await view({ 'get-project-worktrees': listing([worktreeRepo([MAIN, ...clean])]) });
  await at(opened, 2);
  await keys(opened, ...clean.flatMap(() => ['space', 'down']));
  await keys(opened, 'd', 'down', 'return', 'y');
  const done = await opened.see();
  for (const { branch } of clean) assert.ok(done.includes(`app · ${branch}: removed`), branch);
  await opened.destroy();
});

test('removes the merged ones, ticked or not, with their branches', async () => {
  const opened = await view();
  await keys(opened, '.', 'down', 'return');
  const panel = await opened.see();
  assert.match(panel, /Remove merged worktrees in app/);
  assert.match(panel, /Merged into main/);
  // feat has a session running, held is locked: neither is ticked until asked.
  assert.match(await keys(opened, 'return'), /Tick at least one worktree/);
  await keys(opened, 'b', 'return', 'b', 'escape', 'space', 'down', 'space', 't', 't', 'return');
  assert.match(await opened.see(), /Remove 1 merged worktree\?/);
  // The yes starts on No.
  await keys(opened, 'return');
  assert.equal(opened.link.callsOf('worktree-remove').length, 0);
  await keys(opened, 'return', 'y');
  assert.deepEqual(sent(opened, 'worktree-remove'), ['/work/app.worktrees/feat', { deleteBranch: true }]);
  assert.match(await opened.see(), /Removed 1 merged worktree/);
  await opened.destroy();
});

test('says which merged ones could not go, and when there is no base', async () => {
  let asked = 0;
  const opened = await view({ 'worktree-remove': () => (++asked === 1 ? { error: 'busy' } : { ok: true, branchError: 'x' }) });
  await keys(opened, '.', 'down', 'return', 'space', 't', 'return');
  assert.match(await opened.see(), /Their branches stay/);
  await keys(opened, 'y');
  assert.match(await opened.see(), /1 problem/);
  await keys(opened, '.', 'down', 'return', 'space', 'return', 'y');
  assert.match(await opened.see(), /branch stays/);
  await opened.destroy();
  const none = await view({ 'list-worktree-branches': { local: [], remote: [], checkedOut: {}, defaultBranch: null, mainBranch: '' } });
  await keys(none, '.', 'down', 'return');
  assert.match(await none.see(), /no main or master branch/);
  await keys(none, 'escape');
  await none.destroy();
  const failed = await view({ 'list-worktree-branches': { error: 'cannot' } });
  await keys(failed, '.', 'down', 'return');
  assert.match(await failed.see(), /cannot/);
  await failed.destroy();
});

test('makes a worktree, runs the command and opens a session', async () => {
  const opened = await view({ 'get-project-worktrees': listing(repositories, { postCreateCmd: 'npm ci', startAfterCreate: 'claude' }) });
  await keys(opened, 'n');
  await opened.run(() => sleep(200));
  assert.match(await opened.see(), /app\.worktrees\/made/);
  await keys(opened, 'ctrl+s');
  assert.match(await opened.see(), /Name the new branch/);
  await keys(opened, 'down');
  await opened.type('made');
  await keys(opened, 'ctrl+s');
  assert.match(await opened.see(), /post-create command finished/);
  assert.equal(opened.link.callsOf('launch-session').length, 1);
  // Kept, so that it has its row and starts again if it ends before it saves a message.
  assert.equal(keptStart(opened.hosts.stores.preferences, 's2')?.['projectPath'], '/work/app.worktrees/made');
  await opened.destroy();
});

test('the form says when the CLI of the session it is to open cannot start', async () => {
  const opened = await view({
    'get-project-worktrees': listing(repositories, { startAfterCreate: 'codex' }),
    'check-installation-part': { id: 'codex', label: 'Codex', state: 'fix', text: 'Not found.' },
  });
  assert.match(await keys(opened, 'n'), /Codex: Not found\./);
  await opened.destroy();
});

test('a new worktree that fails, a command that fails and a session that does not start', async () => {
  const opened = await view({ 'worktree-create': { error: 'exists' } });
  await keys(opened, 'n', 'down');
  await opened.type('x');
  assert.match(await keys(opened, 'ctrl+s'), /exists/);
  await opened.destroy();
  const after = await view({
    'get-project-worktrees': listing(repositories, { postCreateCmd: 'npm ci', startAfterCreate: 'codex' }),
    'worktree-run-post-create': { error: 'exit 1' },
    'worktree-create': { ok: true, worktree: { path: '/p', branch: 'b', mainPath: '/work/app' }, attached: true, copied: [], warnings: ['careful'], postCreateCmd: 'npm ci' },
    'launch-session': { error: 'no codex' },
  });
  await keys(after, 'n', 'down');
  await after.type('b');
  assert.match(await keys(after, 'ctrl+s'), /no codex/);
  await after.destroy();
});

test('the branches of an existing or a remote one are offered, and the form is left', async () => {
  const opened = await view();
  await keys(opened, 'n', 'right');
  assert.match(await opened.see(), /‹ dev ›/);
  await keys(opened, 'right');
  assert.match(await opened.see(), /Local branch/);
  await keys(opened, 'right');
  assert.match(await opened.see(), /At/);
  await keys(opened, 'left', 'down', 'down', 'down');
  await opened.type('z');
  await keys(opened, 'escape');
  assert.equal(opened.link.callsOf('worktree-create').length, 0);
  await opened.destroy();
  const failed = await view({ 'list-env-files': { error: 'denied' } });
  await keys(failed, 'n');
  assert.match(await failed.see(), /denied/);
  await failed.destroy();
});

test('shows what a worktree holds, with the diffs', async () => {
  const opened = await view();
  await at(opened, 2);
  const panel = await keys(opened, 'c');
  assert.match(panel, /What feat holds/);
  assert.match(panel, /2 uncommitted files/);
  assert.match(panel, /wip/);
  assert.match(panel, /added line/);
  await keys(opened, 'down', 'return', 'right', 'left', 'escape');
  assert.doesNotMatch(await opened.see(), /What feat holds/);
  await opened.destroy();
});

test('a worktree with nothing that is nowhere else, and one that cannot be read', async () => {
  const clean = await view({
    'worktree-changes': { ok: true, path: '/p', isMain: false, branch: 'feat', detached: false, head: 'a', locked: false, operation: null, ahead: 0, behind: 0, changes: [], changesTotal: 0, stats: null, lastCommit: null, unpushed: { kind: 'none', base: '', total: 0, commits: [], truncated: false } },
  });
  await at(clean, 2);
  assert.match(await keys(clean, 'c'), /Nothing uncommitted/);
  await clean.destroy();
  const failed = await view({ 'worktree-changes': { error: 'gone' } });
  await at(failed, 2);
  assert.match(await keys(failed, 'c'), /gone/);
  await failed.destroy();
});

test('saves the settings, the agents hook too', async () => {
  const opened = await view();
  const panel = await keys(opened, 'e');
  assert.match(panel, /feature\/example goes to \/work\/app\.worktrees\/feature-example/);
  await opened.type('/x');
  await keys(opened, 'ctrl+s');
  assert.match(await opened.see(), /Worktree settings saved/);
  assert.match(JSON.stringify(sent(opened, 'set-worktree-settings')[0]), /"pathTemplate":"\$BASE_PATH\.worktrees\/\$REF_NAME\/x"/);
  await keys(opened, 'e', 'tab', 'tab', 'tab', 'tab', 'space', 'ctrl+s');
  assert.equal(opened.link.callsOf('set-worktree-agent-hook').length, 1);
  await keys(opened, 'e', 'escape');
  await opened.destroy();
  const failed = await view({ 'set-worktree-settings': { error: 'no' } }, { missing: ['set-worktree-agent-hook'] });
  await keys(failed, 'e', 'ctrl+s');
  assert.match(await failed.see(), /no/);
  await failed.destroy();
});

test('a removal of several whose connection is lost keeps each, saying why', async () => {
  const opened = await view({ 'worktree-remove': () => Promise.reject(new Error('lost')) });
  await at(opened, 1);
  await keys(opened, 'space');
  await at(opened, 2);
  await keys(opened, 'space', 'd', 'down', 'down', 'down', 'return', 'y');
  assert.match(await opened.see(), /kept, lost/);
  await opened.destroy();
});
