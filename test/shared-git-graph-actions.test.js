// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const { expect } = require('@playwright/test');
const { defaultRemote, forceRetry, pushAction, rowActions, usesNetwork } = require('../shared/src/git-graph-actions.ts');

const row = (extra = {}) => ({ hash: 'abc1234def', shortHash: 'abc1234', parents: ['p1'], kind: 'commit', subject: 'Fix login', ...extra });

test('a commit with branches offers the branch actions, never deleting the current one', () => {
  const actions = rowActions(row({ refs: { heads: ['main', 'feature'], remotes: [{ remote: 'origin', name: 'feature' }], tags: ['v1'] } }), { currentBranch: 'main', remotes: ['origin'], upstreams: { feature: 'origin/feature' } });
  const labels = actions.map((a) => a.label);
  expect(labels).toContain('Check out feature');
  expect(labels).toContain('Merge feature into main');
  expect(labels).toContain('Delete feature');
  expect(labels).not.toContain('Delete main');
  expect(labels).not.toContain('Check out main');
  expect(labels).toContain('Pull origin/feature into main');
  // A branch that tracks a remote goes there, as git would choose; one that does not is published and tracked.
  expect(actions.find((a) => a.label === 'Push feature to origin')?.params).toEqual({ branch: 'feature', remotes: [], setUpstream: false, force: 'none' });
  expect(actions.find((a) => a.label === 'Push main to origin (and track it)')?.params).toEqual({ branch: 'main', remotes: ['origin'], setUpstream: true, force: 'none' });
  expect(actions.find((a) => a.label === 'Push tag v1 to origin')?.params).toEqual({ tagName: 'v1', remotes: ['origin'] });
  expect(actions.find((a) => a.label === 'Delete tag v1')?.confirm).toBe('Delete tag v1?');
});

test('the actions that talk to a remote wait for one another, the others do not', () => {
  const actions = rowActions(row({ refs: { heads: ['main', 'feature'], remotes: [{ remote: 'origin', name: 'feature' }], tags: ['v1'] } }), { currentBranch: 'main', remotes: ['origin'] });
  const network = actions.filter(usesNetwork).map((a) => a.label);
  expect(network).toEqual(expect.arrayContaining(['Pull origin/feature into main', 'Push main to origin (and track it)', 'Push tag v1 to origin', 'Delete origin/feature']));
  expect(network).not.toContain('Check out feature');
  expect(usesNetwork({ actionId: 'fetchAllRemotes' })).toBe(true);
});

test('a merge commit picks its first parent for cherry-pick and revert, and cannot be dropped', () => {
  const actions = rowActions(row({ parents: ['p1', 'p2'] }), { currentBranch: 'main', remotes: [] });
  expect(actions.find((a) => a.actionId === 'cherryPick')?.params).toEqual({ commit: 'abc1234def', parent: 1 });
  expect(actions.some((a) => a.actionId === 'dropCommit')).toBe(false);
  expect(actions.find((a) => a.label === 'Reset main here (discard changes)')?.confirm).toMatch(/discards all uncommitted and committed changes/);
});

test('stashes and uncommitted changes have their own actions', () => {
  const stash = rowActions(row({ kind: 'stash', stashIndex: 2, subject: 'WIP', hash: 'st4sh' }), { currentBranch: 'main', remotes: [] });
  expect(stash.map((a) => a.params.stashRef)).toEqual(['stash@{2}', 'stash@{2}', 'stash@{2}', 'stash@{2}']);
  // The computer checks the stash is still the one seen here.
  expect(stash.every((a) => a.params.stashHash === 'st4sh')).toBe(true);
  expect(rowActions(row({ kind: 'stash', stashIndex: null }), { currentBranch: 'main', remotes: [] })).toEqual([]);
  expect(stash.find((a) => a.actionId === 'stashDrop')?.confirm).toBe('Drop stash "WIP"? This cannot be undone.');
  const changes = rowActions(row({ kind: 'uncommitted', hash: '#uncommitted' }), { currentBranch: 'main', remotes: [] });
  expect(changes.map((a) => a.actionId)).toEqual(['stashPush', 'resetUncommitted', 'cleanUntracked']);
});

test('deleting a branch that is not merged asks before forcing it', () => {
  const del = rowActions(row({ refs: { heads: ['old'], remotes: [], tags: [] } }), { currentBranch: 'main', remotes: [] }).find((a) => a.actionId === 'deleteBranch');
  expect(forceRetry(del, "error: the branch 'old' is not fully merged")).toMatchObject({ params: { name: 'old', forceDelete: true }, confirm: 'Branch "old" is not fully merged. Force delete anyway?' });
  expect(forceRetry(del, 'some other error')).toBeNull();
});

test('Mercurial pushes to the path named default, and nothing is offered with no remote', () => {
  expect(pushAction('main', null, ['origin', 'default'], true)).toEqual({ label: 'Push main to default', actionId: 'pushBranch', params: { branch: 'main', remotes: ['default'], setUpstream: false, force: 'none' } });
  expect(pushAction('main', null, ['mirror'], true)).toMatchObject({ label: 'Push main to mirror' });
  expect(pushAction('main', undefined, [])).toBeNull();
});

test('with no branch checked out there is nothing to merge into, and a tag with no remote only goes', () => {
  const actions = rowActions(row({ refs: { heads: ['feature'], remotes: [], tags: ['v1'] } }), { currentBranch: null, remotes: [] });
  const labels = actions.map((action) => action.label);
  expect(labels).toContain('Check out feature');
  expect(labels.some((label) => label.startsWith('Merge ') || label.startsWith('Rebase '))).toBe(false);
  expect(labels.filter((label) => label.includes('tag v1'))).toEqual(['Delete tag v1']);
});

test('the default remote is origin, else the first there is', () => {
  expect(defaultRemote(['mirror', 'origin'])).toBe('origin');
  expect(defaultRemote(['mirror', 'other'])).toBe('mirror');
  expect(defaultRemote([])).toBeNull();
});
