// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { setup, flushAsync, openDialogNode } = require('./helpers/git-graph-dialogs-rig');
const test = require('node:test');
const assert = require('node:assert/strict');

// --- The module under test ---
//
// escapeHtml/escapeAttr are the real ui/utils functions the module imports (a
// security test here must fail the moment the real escaping logic regresses):
// escapeHtml builds a div, sets its textContent and reads its innerHTML, which
// the fake DOM below answers for a div that holds only text.
const dialogs = require(srcPaths.file('src/renderer/views/git-graph/dialogs/dialogs.ts'));

// --- Defaults match GlobalPrefs.dialogDefaults exactly ---

test('Add Tag opens with Lightweight type unchecked Push-to-remote, matching the documented default', async () => {
  setup();
  dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 'h1234' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-addtag-type').value, 'lightweight');
  assert.equal(dialog.querySelector('#gg-addtag-message').disabled, true);
  assert.equal(dialog.querySelector('#gg-addtag-push').checked, false);
  assert.match(dialog.querySelector('h3').textContent, /Add tag to commit h1234/);
});

test('Create Branch opens with Check out unchecked, matching the documented default', async () => {
  setup();
  dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-createbranch-checkout').checked, false);
});

test('Merge opens with No-Fast-Forward checked, Squash/No-Commit unchecked, matching the documented default', async () => {
  setup();
  dialogs.gitGraphShowMergeDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', ref: 'feature' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-merge-noff').checked, true);
  assert.equal(dialog.querySelector('#gg-merge-squash').checked, false);
  assert.equal(dialog.querySelector('#gg-merge-nocommit').checked, false);
  assert.equal(dialog.querySelector('.gg-merge-squashformat').hidden, true);
  assert.match(dialog.querySelector('h3').textContent, /Merge into current branch main/);
});

test('Pull opens with No-Fast-Forward UNCHECKED (differs from Merge), matching the documented default', async () => {
  setup();
  dialogs.gitGraphShowPullBranchDialog({ projectId: 'p', folderPath: '/r', remote: 'origin', shortName: 'feature', currentBranch: 'main' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-pull-noff').checked, false);
});

test('Rebase opens with Ignore Date checked and Launch Interactive unchecked, matching the documented default', async () => {
  setup();
  dialogs.gitGraphShowRebaseDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', upstream: 'feature', upstreamLabel: 'feature' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-rebase-ignoredate').checked, true);
  assert.equal(dialog.querySelector('#gg-rebase-interactive').checked, false);
});

test('Merge forwards refType/remote through to the merge action, so qualifyRef can resolve the target', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowMergeDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', ref: 'feature', refType: 'remote-branch', remote: 'origin' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.equal(runCalls[0].params.ref, 'feature');
  assert.equal(runCalls[0].params.refType, 'remote-branch');
  assert.equal(runCalls[0].params.remote, 'origin');
});

test("Rebase forwards the upstream's refType/remote through to the rebase action", async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowRebaseDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', upstream: 'feature', upstreamLabel: 'feature', upstreamRefType: 'branch' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.equal(runCalls[0].params.upstream, 'feature');
  assert.equal(runCalls[0].params.refType, 'branch');
});

test('Reset current branch to Commit defaults to Mixed', async () => {
  setup();
  dialogs.gitGraphShowResetToCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', currentBranch: 'main' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-resettocommit-mode').value, 'mixed');
});

test('Clean untracked files defaults "Also remove directories" to unchecked', async () => {
  setup();
  dialogs.gitGraphShowCleanUntrackedDialog({ projectId: 'p', folderPath: '/r' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-clean-dirs').checked, false);
});

test('Push Branch defaults Set Upstream to checked and Force to none', async () => {
  setup();
  dialogs.gitGraphShowPushBranchDialog({ projectId: 'p', folderPath: '/r', name: 'feature', remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-pushbranch-upstream').checked, true);
  assert.equal(dialog.querySelector('#gg-pushbranch-force').value, 'none');
  assert.equal(dialog.querySelector('.gg-pushbranch-remote').checked, true);
});

test('Stash uncommitted changes defaults Include Untracked to checked', async () => {
  setup();
  dialogs.gitGraphShowStashPushDialog({ projectId: 'p', folderPath: '/r' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-stashpush-untracked').checked, true);
});

test('Apply Stash / Pop Stash default Reinstate Index to unchecked', async () => {
  setup();
  dialogs.gitGraphShowApplyStashDialog({ projectId: 'p', folderPath: '/r', stashRef: 'stash@{0}' });
  assert.equal(openDialogNode().querySelector('#gg-applystash-index').checked, false);
  dialogs.gitGraphShowPopStashDialog({ projectId: 'p', folderPath: '/r', stashRef: 'stash@{0}' });
  assert.equal(openDialogNode().querySelector('#gg-popstash-index').checked, false);
});

test('Delete Branch defaults Force Delete to unchecked', async () => {
  setup();
  dialogs.gitGraphShowDeleteBranchDialog({ projectId: 'p', folderPath: '/r', name: 'feature' });
  assert.equal(openDialogNode().querySelector('#gg-deletebranch-force').checked, false);
});

test('Fetch into Local Branch defaults Force Fetch to unchecked', async () => {
  setup();
  dialogs.gitGraphShowFetchIntoLocalBranchDialog({ projectId: 'p', folderPath: '/r', remote: 'origin', shortName: 'feature', localName: 'feature' });
  assert.equal(openDialogNode().querySelector('#gg-fetchlocal-force').checked, false);
});

test('Cherry Pick defaults No Commit / Record Origin to unchecked and hides Parent for a non-merge commit', async () => {
  setup();
  dialogs.gitGraphShowCherryPickDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', parents: ['p1'] });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-cherrypick-nocommit').checked, false);
  assert.equal(dialog.querySelector('#gg-cherrypick-recordorigin').checked, false);
  assert.equal(dialog.querySelector('#gg-cherrypick-parent'), null);
});

test('Cherry Pick shows a Parent selector for a merge commit', async () => {
  setup();
  dialogs.gitGraphShowCherryPickDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', parents: ['p1', 'p2'] });
  const dialog = openDialogNode();
  assert.notEqual(dialog.querySelector('#gg-cherrypick-parent'), null);
  assert.equal(dialog.querySelector('#gg-cherrypick-parent').value, '1');
});

test('An explicit params.defaults overrides the documented-default fallback', async () => {
  setup();
  dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', defaults: { type: 'lightweight', pushToRemote: true } });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-addtag-type').value, 'lightweight');
  assert.equal(dialog.querySelector('#gg-addtag-push').checked, true);
});

test('Add Tag\'s "push to remote" step calls pushTag with tagName/remotes, matching what the action reads', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-addtag-name').value = 'v1';
  dialog.querySelector('#gg-addtag-push').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  const pushCall = runCalls.find((c) => c.actionId === 'pushTag');
  assert.deepEqual(pushCall.params, { tagName: 'v1', remotes: ['origin'] });
});

// --- Enter submits, Escape cancels, IME composition guard ---

test('Enter on a text field submits the dialog and calls runGitGraphAction with the exact actionId/params', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'proj-1', folderPath: '/repo', commitHash: 'deadbeef' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-createbranch-name').value = 'my-branch';
  global.document._dispatchKeydown({ key: 'Enter', target: dialog.querySelector('#gg-createbranch-name') });
  const result = await promise;
  assert.deepEqual(runCalls, [{ projectId: 'proj-1', folderPath: '/repo', actionId: 'createBranch', params: { name: 'my-branch', commit: 'deadbeef', checkOut: false } }]);
  assert.deepEqual(result, { ok: true });
});

test('Escape cancels the dialog and resolves null without calling any action', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  global.document._dispatchKeydown({ key: 'Escape' });
  const result = await promise;
  assert.equal(result, null);
  assert.equal(runCalls.length, 0);
  // Escape must also detach the document-level keydown listener.
  assert.equal(global.document._keydownListenerCount(), 0);
});

test('an IME-composition Enter does not submit; a plain Enter right after does', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-createbranch-name').value = 'ok-name';
  global.document._dispatchKeydown({ key: 'Enter', isComposing: true, target: dialog.querySelector('#gg-createbranch-name') });
  assert.equal(runCalls.length, 0, 'a composing Enter must not submit');
  global.document._dispatchKeydown({ key: 'Enter', keyCode: 229, target: dialog.querySelector('#gg-createbranch-name') });
  assert.equal(runCalls.length, 0, 'a legacy keyCode-229 Enter must not submit either');
  global.document._dispatchKeydown({ key: 'Enter', target: dialog.querySelector('#gg-createbranch-name') });
  await promise;
  assert.equal(runCalls.length, 1);
});

test('a plain Enter inside a <textarea> inserts a newline instead of submitting', async () => {
  const { runCalls } = setup();
  dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  global.document._dispatchKeydown({ key: 'Enter', target: dialog.querySelector('#gg-addtag-message') });
  assert.equal(runCalls.length, 0);
});

// --- Reference-name validation runs before any action call ---

test('an invalid ref name is rejected before runGitGraphAction is ever called', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-createbranch-name').value = '-oops';
  dialog.querySelector('.gg-dialog-primary').onclick();
  assert.equal(runCalls.length, 0);
  assert.equal(dialog.querySelector('.gg-dialog-error').hidden, false);
  await flushAsync();
  dialog.querySelector('#gg-createbranch-name').value = 'fine-name';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.equal(runCalls.length, 1);
});

test('reference-input space substitution turns typed spaces into hyphens/underscores before validation', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', spaceSubstitution: 'hyphen' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-createbranch-name').value = 'my new branch';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.equal(runCalls[0].params.name, 'my-new-branch');
});

// --- addTag / createBranch collision-guard follow-up ---

test('Add Tag offers to replace an existing tag on collision, then retries', async () => {
  let call = 0;
  const { runCalls } = setup({
    confirm: () => true,
    runGitGraphAction: ({ actionId }) => {
      call++;
      if (actionId === 'addTag' && call === 1) return { error: "fatal: tag 'v1' already exists" };
      return { ok: true };
    },
  });
  const promise = dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-addtag-name').value = 'v1';
  dialog.querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.deepEqual(
    runCalls.map((c) => c.actionId),
    ['addTag', 'deleteTag', 'addTag'],
  );
  assert.deepEqual(result, { ok: true });
});

test('Add Tag leaves the dialog open with an inline error when the user declines to replace', async () => {
  const { runCalls } = setup({
    confirm: () => false,
    runGitGraphAction: () => ({ error: "fatal: tag 'v1' already exists" }),
  });
  dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-addtag-name').value = 'v1';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await flushAsync();
  assert.equal(runCalls.length, 1);
  assert.equal(dialog.querySelector('.gg-dialog-error').hidden, false);
});
