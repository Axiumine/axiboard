// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const { expect } = require('@playwright/test');
const { commitDropVisible, defaultRemote, pushAction, resetFileAction, rowActions, usesNetwork } = require('../shared/src/git-graph-actions.ts');
const { startValues } = require('../shared/src/git-graph-form.ts');

const row = (extra = {}) => ({ hash: 'abc1234def', shortHash: 'abc1234', parents: ['p1'], kind: 'commit', subject: 'Fix login', ...extra });
const REFS = { heads: ['main', 'feature'], remotes: [{ remote: 'origin', name: 'feature' }], tags: ['v1'] };
const labels = (actions) => actions.map((action) => action.label);
const named = (actions, label) => actions.find((action) => action.label === label);
const field = (action, id) => action.form.fields.find((one) => one.id === id);

/** What the form of an action runs, sent with its first values and these. */
async function sent(action, values = {}) {
  const ran = [];
  const io = { run: async (actionId, params) => ran.push([actionId, params]) && { ok: true }, runEach: async (actionId, list) => ran.push(...list.map((params) => [actionId, params])) && { ok: true }, confirm: async () => true };
  await action.form.run({ ...startValues(action.form), ...values }, io);
  return ran;
}

test('a commit with branches offers the branch actions, never deleting the current one', () => {
  const actions = rowActions(row({ refs: REFS }), { currentBranch: 'main', remotes: ['origin'], upstreams: { feature: 'origin/feature' } });
  expect(labels(actions)).toEqual([
    'Push main…',
    'Rename main…',
    'Check out feature',
    'Merge feature into main…',
    'Rebase main onto feature…',
    'Push feature…',
    'Rename feature…',
    'Delete feature…',
    'Check out origin/feature…',
    'Merge origin/feature into main…',
    'Pull origin/feature into main…',
    'Fetch origin/feature into a local branch…',
    'Delete origin/feature…',
    'Push tag v1…',
    'Delete tag v1…',
    'Check out this commit…',
    'New branch here…',
    'New tag here…',
    'Cherry Pick…',
    'Revert…',
    'Merge this commit into main…',
    'Rebase main onto this commit…',
    'Reset main to this commit…',
    'Drop this commit…',
  ]);
  expect(actions.filter((action) => action.destructive).map((action) => action.actionId)).toEqual(['deleteBranch', 'deleteRemoteBranch', 'deleteTag', 'dropCommit']);
});

test('a commit is merged and rebased onto, but not the one that is checked out', async () => {
  const actions = rowActions(row(), { currentBranch: 'main', headHash: 'other', remotes: [] });
  expect(await sent(named(actions, 'Merge this commit into main…'))).toEqual([['merge', expect.objectContaining({ ref: 'abc1234def', refType: 'hash', noFastForward: true })]]);
  const rebase = named(actions, 'Rebase main onto this commit…');
  expect(rebase.form.title).toBe('Rebase current branch main on abc1234');
  expect(await sent(rebase)).toEqual([['rebase', { upstream: 'abc1234def', refType: 'hash', remote: undefined, ignoreDate: true }]]);
  const head = rowActions(row(), { currentBranch: 'main', headHash: 'abc1234def', remotes: [] });
  expect(labels(head)).not.toContain('Merge this commit into main…');
  expect(labels(head)).not.toContain('Rebase main onto this commit…');
  expect(labels(head)).toContain('Reset main to this commit…');
});

test('the branch of a remote is merged as it is', async () => {
  const actions = rowActions(row({ refs: REFS }), { currentBranch: 'main', remotes: ['origin'] });
  expect(await sent(named(actions, 'Merge origin/feature into main…'), { noff: false })).toEqual([['merge', expect.objectContaining({ ref: 'feature', refType: 'remote-branch', remote: 'origin', noFastForward: false })]]);
});

test('a push starts from the remote the branch tracks, and replacing the remote one asks first', async () => {
  const context = { currentBranch: 'main', remotes: ['origin', 'fork'], upstreams: { feature: 'fork/feature' } };
  const actions = rowActions(row({ refs: REFS }), context);
  expect(field(named(actions, 'Push feature…'), 'remotes')).toMatchObject({ names: ['origin', 'fork'], value: ['fork'] });
  expect(field(named(actions, 'Push main…'), 'remotes').value).toEqual(['origin']);
  const asked = [];
  const io = { runEach: async () => ({ ok: true }), confirm: async (text) => asked.push(text) === 0 };
  const { form } = named(actions, 'Push main…');
  expect(await form.run({ ...startValues(form), force: 'lease' }, io)).toBeNull();
  expect(await form.run({ ...startValues(form), force: 'force' }, io)).toBeNull();
  expect(asked).toEqual(['This replaces the branch on the remote with yours. Commits there that yours does not have are lost. It is refused if the remote changed since it was last fetched.', 'This replaces the branch on the remote with yours. Commits there that yours does not have are lost.']);
});

test('deleting a branch offers the remotes that have one of its name', () => {
  const remoteBranches = [
    { remote: 'origin', name: 'feature' },
    { remote: 'fork', name: 'other' },
  ];
  const actions = rowActions(row({ refs: REFS }), { currentBranch: 'main', remotes: ['origin', 'fork'], remoteBranches });
  expect(field(named(actions, 'Delete feature…'), 'remotes').names).toEqual(['origin']);
  expect(field(named(actions, 'Delete tag v1…'), 'remotes').names).toEqual(['origin', 'fork']);
});

test('the forms start from what the user chose, and a new tag from the next number', async () => {
  const defaults = { merge: { noFastForward: false, noCommit: true }, addTag: 'broken', referenceInputSpaceSubstitution: 'hyphen' };
  const actions = rowActions(row({ refs: REFS }), { currentBranch: 'main', remotes: [], tags: ['v1.2', 'v3.0'], defaults });
  expect(startValues(named(actions, 'Merge feature into main…').form)).toMatchObject({ noff: false, nocommit: true });
  expect(startValues(named(actions, 'New tag here…').form)).toMatchObject({ name: 'v4.0', type: 'lightweight' });
  expect(await sent(named(actions, 'New branch here…'), { name: ' my topic ' })).toEqual([['createBranch', { name: 'my-topic', commit: 'abc1234def', checkOut: false }]]);
});

test('the actions that talk to a remote wait for one another, the others do not', () => {
  const actions = rowActions(row({ refs: REFS }), { currentBranch: 'main', remotes: ['origin'] });
  const network = labels(actions.filter(usesNetwork));
  expect(network).toEqual(['Push main…', 'Push feature…', 'Pull origin/feature into main…', 'Fetch origin/feature into a local branch…', 'Delete origin/feature…', 'Push tag v1…']);
  expect(usesNetwork({ actionId: 'fetchAllRemotes' })).toBe(true);
});

test('a merge commit asks which parent for cherry-pick and revert, and cannot be dropped', () => {
  const actions = rowActions(row({ parents: ['p1', 'p2'] }), { currentBranch: 'main', remotes: [] });
  expect(field(named(actions, 'Cherry Pick…'), 'parent').options).toHaveLength(2);
  expect(field(named(actions, 'Revert…'), 'parent').options).toHaveLength(2);
  expect(labels(actions)).not.toContain('Drop this commit…');
});

test('stashes and uncommitted changes have their own actions', async () => {
  const stash = rowActions(row({ kind: 'stash', stashIndex: 2, subject: 'WIP', hash: 'st4sh' }), { currentBranch: 'main', remotes: [] });
  expect(labels(stash)).toEqual(['Apply Stash…', 'Pop Stash…', 'New branch from Stash…', 'Drop Stash…']);
  // The computer checks the stash is still the one seen here.
  for (const action of stash) expect((await sent(action, { name: 'x' }))[0][1]).toMatchObject({ stashRef: 'stash@{2}', stashHash: 'st4sh' });
  expect(named(stash, 'Drop Stash…').form.warning).toBe('Drop stash "WIP"? This cannot be undone.');
  expect(rowActions(row({ kind: 'stash', stashIndex: null }), { currentBranch: 'main', remotes: [] })).toEqual([]);
  expect((await sent(rowActions(row({ kind: 'stash', stashIndex: 0, stashRef: 'shelf' }), { currentBranch: 'main', remotes: [] })[0]))[0][1].stashRef).toBe('shelf');
  const changes = rowActions(row({ kind: 'uncommitted', hash: '#uncommitted' }), { currentBranch: 'main', remotes: [] });
  expect(labels(changes)).toEqual(['Stash uncommitted changes…', 'Reset uncommitted changes…', 'Clean untracked files…']);
});

test('on Mercurial the words are its own, and what it does not have is not asked', async () => {
  const context = { currentBranch: 'main', remotes: ['mirror', 'default'], hg: true, interactive: true, defaults: { pushBranch: { force: 'lease' } } };
  const actions = rowActions(row({ refs: REFS }), context);
  expect(labels(actions)).toEqual(expect.arrayContaining(['Graft…', 'Backout…']));
  expect(named(actions, 'Graft…').form).toMatchObject({ title: 'Graft Commit abc1234', submit: 'Graft' });
  const push = named(actions, 'Push main…').form;
  expect(startValues(push)).toEqual({ remotes: ['default'], force: 'none' });
  expect(push.fields[1].options.map((option) => option.value)).toEqual(['none', 'force']);
  expect(named(actions, 'Merge feature into main…').form.fields.map((one) => one.id)).toEqual(['noff', 'nocommit']);
  expect(named(actions, 'Pull origin/feature into main…').form.fields.map((one) => one.id)).toEqual(['noff']);
  expect(named(actions, 'Rebase main onto feature…').form.fields).toEqual([]);
  const shelf = rowActions(row({ kind: 'stash', stashIndex: 0, stashRef: 'wip' }), context);
  expect(labels(shelf)).toEqual(['Unshelve and Keep…', 'Unshelve…', 'New branch from Shelve…', 'Delete Shelve…']);
  expect(shelf[0].form.fields).toEqual([]);
  // What runs at once has no form to reword.
  expect(named(actions, 'Check out feature').form).toBeUndefined();
});

test('an interactive rebase is offered where a terminal can be opened for it', () => {
  const offered = (interactive) =>
    named(rowActions(row(), { currentBranch: 'main', remotes: [], interactive }), 'Rebase main onto this commit…')
      .form.fields.map((one) => one.id)
      .join();
  expect(offered(true)).toBe('ignoredate,interactive');
  expect(offered(false)).toBe('ignoredate');
});

test('a file is put back as it was at a commit, after a yes', async () => {
  const action = resetFileAction(row(), 'src/a.ts');
  expect(action).toMatchObject({ label: 'Reset File to this Revision…', destructive: true });
  expect(action.form.warning).toBe('Reset "src/a.ts" in the working tree to its content at abc1234? Uncommitted changes to this file will be lost.');
  expect(await sent(action)).toEqual([['resetFileToRevision', { commit: 'abc1234def', relPath: 'src/a.ts' }]]);
});

test('a push with no question goes to the remote the branch tracks, or to the usual one, which it then tracks', () => {
  expect(pushAction('feature', 'origin/feature', ['origin'])).toEqual({ label: 'Push feature to origin', actionId: 'pushBranch', params: { branch: 'feature', remotes: [], setUpstream: false, force: 'none' } });
  expect(pushAction('main', null, ['origin'])).toEqual({ label: 'Push main to origin (and track it)', actionId: 'pushBranch', params: { branch: 'main', remotes: ['origin'], setUpstream: true, force: 'none' } });
  expect(pushAction('main', null, ['origin', 'default'], true)).toEqual({ label: 'Push main to default', actionId: 'pushBranch', params: { branch: 'main', remotes: ['default'], setUpstream: false, force: 'none' } });
  expect(pushAction('main', null, ['mirror'], true)).toMatchObject({ label: 'Push main to mirror' });
  expect(pushAction('main', undefined, [])).toBeNull();
});

test('with no branch checked out there is nothing to merge into, and with no remote nothing to push to', () => {
  const actions = labels(rowActions(row({ refs: { heads: ['feature'], remotes: [{ remote: 'origin', name: 'x' }], tags: ['v1'] } }), { currentBranch: null, remotes: [] }));
  expect(actions).toContain('Check out feature');
  expect(actions.some((label) => /^(Merge|Rebase|Pull|Push|Reset) /.test(label))).toBe(false);
  expect(actions.filter((label) => label.includes('tag v1'))).toEqual(['Delete tag v1…']);
});

test('the default remote is origin, else the first there is', () => {
  expect(defaultRemote(['mirror', 'origin'])).toBe('origin');
  expect(defaultRemote(['mirror', 'other'])).toBe('mirror');
  expect(defaultRemote([])).toBeNull();
});

test("the computer's menu drops only a commit with one child that is no merge, and a parent", () => {
  expect(commitDropVisible(null)).toBe(false);
  expect(commitDropVisible({})).toBe(false);
  expect(commitDropVisible({ parents: ['a', 'b'] })).toBe(false);
  expect(commitDropVisible({ parents: ['a'] })).toBe(false);
  expect(commitDropVisible({ parents: ['a'], children: [{ parents: ['x', 'y'] }] })).toBe(false);
  expect(commitDropVisible({ parents: ['a'], children: [{}] })).toBe(true);
});
