// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { resetWindowApi, menus, labels } = require('./helpers/git-graph-menus-world');

// --- Commit menu ---

test('commit menu: Select for Compare ticks the commit, Unselect once ticked, Compare with the selected one on the others', () => {
  resetWindowApi();
  const calls = [];
  const ticked = new Set();
  const base = {
    projectId: 'p',
    folderPath: '/repo',
    head: { hash: 'zzz', branch: 'main' },
    isChecked: (hash) => ticked.has(hash),
    onSelectForCompare: (hash) => calls.push(['select', hash]),
    onCompare: (hash) => calls.push(['compare', hash]),
  };
  const commit = { hash: 'def456', shortHash: 'def456', subject: 's', parents: ['p1'], children: [] };

  const nothingSelected = menus.gitGraphBuildCommitMenu({ ...base, commit });
  assert.equal(labels(nothingSelected)[0], 'Select for Compare');
  assert.ok(!labels(nothingSelected).some((l) => /^Compare with/.test(l)));
  nothingSelected.find((i) => i.id === 'selectForCompare').onClick();
  assert.deepEqual(calls.pop(), ['select', 'def456']);

  ticked.add('def456');
  assert.equal(labels(menus.gitGraphBuildCommitMenu({ ...base, commit }))[0], 'Unselect for Compare');

  const otherSelected = menus.gitGraphBuildCommitMenu({ ...base, commit, compareBase: { hash: 'abc123', label: 'abc1234' } });
  assert.deepEqual(labels(otherSelected).slice(0, 2), ['Compare with abc1234', 'Unselect for Compare']);
  otherSelected.find((i) => i.id === 'compareWithSelected').onClick();
  assert.deepEqual(calls.pop(), ['compare', 'def456']);

  // On the selected commit itself there is nothing to compare with.
  const itself = menus.gitGraphBuildCommitMenu({ ...base, commit, compareBase: { hash: 'def456', label: 'def456' } });
  assert.ok(!labels(itself).some((l) => /^Compare with/.test(l)));
});

test('Uncommitted Changes menu: Select for Compare and Compare with the selected commit come first', () => {
  resetWindowApi();
  const calls = [];
  const items = menus.gitGraphBuildUncommittedMenu({
    projectId: 'p',
    folderPath: '/repo',
    compareBase: { hash: 'abc123', label: 'abc1234' },
    isChecked: () => false,
    onSelectForCompare: (hash) => calls.push(['select', hash]),
    onCompare: (hash) => calls.push(['compare', hash]),
  });
  assert.deepEqual(labels(items).slice(0, 2), ['Compare with abc1234', 'Select for Compare']);
  items.find((i) => i.id === 'selectForCompare').onClick();
  items.find((i) => i.id === 'compareWithSelected').onClick();
  assert.deepEqual(calls, [
    ['select', '#uncommitted'],
    ['compare', '#uncommitted'],
  ]);
});

test('commit menu hides Checkout on the currently checked-out commit, shows it otherwise', () => {
  resetWindowApi();
  const base = { projectId: 'p', folderPath: '/repo', head: { hash: 'abc123', branch: 'main' } };
  const onHead = menus.gitGraphBuildCommitMenu({ ...base, commit: { hash: 'abc123', shortHash: 'abc123', subject: 's', parents: ['p1'], children: [] } });
  assert.equal(labels(onHead).includes('Checkout…'), false);
  const notHead = menus.gitGraphBuildCommitMenu({ ...base, commit: { hash: 'def456', shortHash: 'def456', subject: 's', parents: ['p1'], children: [] } });
  assert.equal(labels(notHead).includes('Checkout…'), true);
});

test('commit menu shows Drop only for a single non-merge child, hides it for 0/2+ children, a merge child, or a merge commit itself', () => {
  resetWindowApi();
  const base = { projectId: 'p', folderPath: '/repo', head: { hash: 'zzz', branch: 'main' } };
  const cases = [
    { children: [], expect: false },
    { children: [{ hash: 'c1', parents: ['x'] }], expect: true },
    {
      children: [
        { hash: 'c1', parents: ['x'] },
        { hash: 'c2', parents: ['x'] },
      ],
      expect: false,
    },
    { children: [{ hash: 'c1', parents: ['x', 'y'] }], expect: false },
  ];
  for (const c of cases) {
    const items = menus.gitGraphBuildCommitMenu({ ...base, commit: { hash: 'h', shortHash: 'h', subject: 's', parents: ['p1'], children: c.children } });
    assert.equal(labels(items).includes('Drop…'), c.expect, JSON.stringify(c));
  }
  const mergeCommit = menus.gitGraphBuildCommitMenu({ ...base, commit: { hash: 'h', shortHash: 'h', subject: 's', parents: ['p1', 'p2'], children: [{ hash: 'c1', parents: ['h'] }] } });
  assert.equal(labels(mergeCommit).includes('Drop…'), false);
});

test('GlobalPrefs.contextMenuActionsVisibility hides a specific commit-menu item by id, without leaving a doubled separator', () => {
  resetWindowApi();
  const base = { projectId: 'p', folderPath: '/repo', head: { hash: 'zzz', branch: 'main' }, commit: { hash: 'h', shortHash: 'h', subject: 's', parents: ['p1'], children: [] } };
  const shown = menus.gitGraphBuildCommitMenu(base);
  assert.equal(labels(shown).includes('Create Branch…'), true);

  const hidden = menus.gitGraphBuildCommitMenu({ ...base, contextMenuActionsVisibility: { commit: { createBranch: false } } });
  assert.equal(labels(hidden).includes('Create Branch…'), false);
  assert.equal(labels(hidden).includes('Add Tag…'), true, 'an unrelated item stays visible');
  assert.notEqual(hidden[0].sep, true, 'removing the second of two adjacent items must not leave a leading separator');
});

test('gitGraphApplyMenuVisibility collapses the doubled separator left by a hidden middle item down to one, and drops a leading/trailing separator entirely', () => {
  const items = [{ id: 'a', label: 'A' }, { sep: true }, { id: 'b', label: 'B' }, { sep: true }, { id: 'c', label: 'C' }];
  const result = menus.gitGraphApplyMenuVisibility(items, { contextMenuActionsVisibility: { cat: { b: false } } }, 'cat');
  assert.deepEqual(
    result.map((i) => i.id || 'sep'),
    ['a', 'sep', 'c'],
    'one divider survives between the two remaining items, not two',
  );

  const leading = [{ sep: true }, { id: 'a', label: 'A' }];
  assert.deepEqual(
    menus.gitGraphApplyMenuVisibility(leading, {}, 'cat').map((i) => i.id || 'sep'),
    ['a'],
  );
  const trailing = [{ id: 'a', label: 'A' }, { sep: true }];
  assert.deepEqual(
    menus.gitGraphApplyMenuVisibility(trailing, {}, 'cat').map((i) => i.id || 'sep'),
    ['a'],
  );
});

test('commit menu hides Drop for a root commit even with exactly one non-merge child', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildCommitMenu({
    projectId: 'p',
    folderPath: '/repo',
    head: { hash: 'zzz', branch: 'main' },
    commit: { hash: 'root', shortHash: 'root', subject: 's', parents: [], children: [{ hash: 'c1', parents: ['root'] }] },
  });
  assert.equal(labels(items).includes('Drop…'), false);
});

test('gitGraphSuggestNextTagName bumps the highest leading-number tag and keeps the rest of the name, empty when nothing matches', () => {
  assert.equal(menus.gitGraphSuggestNextTagName(['v1.0', 'v2.0']), 'v3.0');
  assert.equal(menus.gitGraphSuggestNextTagName(['release-9']), 'release-10');
  assert.equal(menus.gitGraphSuggestNextTagName(['not-a-version', 'also-none']), '');
  assert.equal(menus.gitGraphSuggestNextTagName([]), '');
});

test('commit menu hides Merge/Rebase when the commit is the current branch tip', () => {
  resetWindowApi();
  const onTip = menus.gitGraphBuildCommitMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'tip', branch: 'main' }, commit: { hash: 'tip', shortHash: 'tip', subject: 's', parents: ['p1'], children: [] } });
  assert.equal(
    labels(onTip).some((l) => l.startsWith('Merge into current branch')),
    false,
  );
  assert.equal(
    labels(onTip).some((l) => l.startsWith('Rebase current branch')),
    false,
  );
  const notTip = menus.gitGraphBuildCommitMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'tip', branch: 'main' }, commit: { hash: 'other', shortHash: 'other', subject: 's', parents: ['p1'], children: [] } });
  assert.equal(labels(notTip).includes('Merge into current branch…'), true);
  assert.equal(
    labels(notTip).some((l) => l.startsWith('Rebase current branch')),
    true,
  );
});

test('commit menu copy actions write exactly the hash and the subject', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildCommitMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'zzz', branch: 'main' }, commit: { hash: 'fullhash40', shortHash: 'fullhas', subject: 'Fix the thing', parents: [], children: [] } });
  items.find((i) => i.label === 'Copy Commit Hash to Clipboard').onClick();
  items.find((i) => i.label === 'Copy Commit Subject to Clipboard').onClick();
  assert.deepEqual(global.window.api.writeClipboard.calls, ['fullhash40', 'Fix the thing']);
});

test('Reset current branch to this Commit is always offered', () => {
  resetWindowApi();
  const items = menus.gitGraphBuildCommitMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'tip', branch: 'main' }, commit: { hash: 'tip', shortHash: 'tip', subject: 's', parents: [], children: [] } });
  assert.equal(labels(items).includes('Reset current branch to this Commit…'), true);
});

// --- Local branch menu ---

test('local branch menu hides Checkout/Delete/Merge/Rebase on the current branch, and select/unselect are mutually exclusive', () => {
  resetWindowApi();
  const current = menus.gitGraphBuildLocalBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, localBranch: { name: 'main', hash: 'h' }, remotes: [], selectedBranchKeys: new Set() });
  assert.equal(labels(current).includes('Checkout Branch'), false);
  assert.equal(labels(current).includes('Delete Branch…'), false);
  assert.equal(
    labels(current).some((l) => l.startsWith('Merge into current branch')),
    false,
  );
  assert.equal(
    labels(current).some((l) => l.startsWith('Rebase current branch')),
    false,
  );

  const other = menus.gitGraphBuildLocalBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, localBranch: { name: 'feature', hash: 'g' }, remotes: [], selectedBranchKeys: new Set() });
  assert.equal(labels(other).includes('Checkout Branch'), true);
  assert.equal(labels(other).includes('Delete Branch…'), true);
  assert.equal(labels(other).includes('Select in Branches Dropdown'), true);
  assert.equal(labels(other).includes('Unselect in Branches Dropdown'), false);

  const selected = menus.gitGraphBuildLocalBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, localBranch: { name: 'feature', hash: 'g' }, remotes: [], selectedBranchKeys: new Set(['feature']) });
  assert.equal(labels(selected).includes('Select in Branches Dropdown'), false);
  assert.equal(labels(selected).includes('Unselect in Branches Dropdown'), true);
});

test('local branch menu View Issue / Create Pull Request are gated on configuration', () => {
  resetWindowApi();
  const noConfig = menus.gitGraphBuildLocalBranchMenu({ projectId: 'p', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, localBranch: { name: 'feature/PROJ-42', hash: 'g' }, remotes: [{ name: 'origin', url: 'https://github.com/acme/widget.git' }], selectedBranchKeys: 'all' });
  assert.equal(labels(noConfig).includes('View Issue'), false);
  assert.equal(labels(noConfig).includes('Create Pull Request…'), false);

  const withConfig = menus.gitGraphBuildLocalBranchMenu({
    projectId: 'p',
    folderPath: '/repo',
    head: { hash: 'h', branch: 'main' },
    localBranch: { name: 'feature/PROJ-42', hash: 'g' },
    remotes: [{ name: 'origin', url: 'https://github.com/acme/widget.git' }],
    selectedBranchKeys: 'all',
    issueLinking: { regex: 'PROJ-(\\d+)', url: 'https://issues.example.com/$1' },
    pullRequestProvider: { kind: 'github' },
    defaultBranch: 'main',
  });
  assert.equal(labels(withConfig).includes('View Issue'), true);
  assert.equal(labels(withConfig).includes('Create Pull Request…'), true);
  withConfig.find((i) => i.label === 'View Issue').onClick();
  assert.equal(global.window.api.openExternal.calls[0], 'https://issues.example.com/42');
  withConfig.find((i) => i.label === 'Create Pull Request…').onClick();
  assert.match(global.window.api.openExternal.calls[1], /^https:\/\/github\.com\/acme\/widget\/compare\/main\.\.\.feature%2FPROJ-42\?expand=1$/);
});

test('local branch Delete Branch offers exactly the remotes that carry a same-named branch, keyed by remote id', () => {
  resetWindowApi();
  let capturedParams = null;
  global.gitGraphShowDeleteBranchDialog = (params) => {
    capturedParams = params;
  };
  try {
    const items = menus.gitGraphBuildLocalBranchMenu({
      projectId: 'p',
      folderPath: '/repo',
      head: { hash: 'h', branch: 'main' },
      localBranch: { name: 'feature', hash: 'g' },
      remotes: [{ name: 'origin' }, { name: 'fork' }],
      selectedBranchKeys: 'all',
      remoteBranchesByLocalName: { feature: [{ remote: 'origin', name: 'feature' }] },
    });
    items.find((i) => i.label === 'Delete Branch…').onClick();
    assert.deepEqual(capturedParams.remoteMatches, [{ name: 'origin' }]);
  } finally {
    delete global.gitGraphShowDeleteBranchDialog;
  }
});

test('local branch Create Archive asks main to show the save dialog itself, with the branch as a filename hint only', async () => {
  const calls = [];
  resetWindowApi({
    saveGitGraphArchive: async (...args) => {
      calls.push(args);
      return { ok: true };
    },
  });
  const items = menus.gitGraphBuildLocalBranchMenu({ projectId: 'proj-1', folderPath: '/repo', head: { hash: 'h', branch: 'main' }, localBranch: { name: 'feature', hash: 'g' }, remotes: [], selectedBranchKeys: 'all' });
  await items.find((i) => i.label === 'Create Archive').onClick();
  assert.deepEqual(calls, [['proj-1', '/repo', { ref: 'feature', refType: 'branch', remote: undefined, suggestedName: 'feature' }]]);
});

test('a commit on a known branch copies its name beside the hash and the subject', () => {
  const commit = { hash: 'abc123', shortHash: 'abc123', subject: 's', parents: ['p1'], children: [] };
  const base = { projectId: 'p', folderPath: '/repo', head: { hash: 'abc123', branch: 'main' }, commit };
  const labelsOf = (ctx) => menus.gitGraphBuildCommitMenu(ctx).map((i) => i.label);
  assert.deepEqual(labelsOf({ ...base, branchName: 'feature/x' }).slice(-3), ['Copy Commit Hash to Clipboard', 'Copy Commit Subject to Clipboard', 'Copy Branch Name to Clipboard']);
  assert.ok(!labelsOf(base).includes('Copy Branch Name to Clipboard'));
});
