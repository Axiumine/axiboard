// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph dialogs: what each one runs when accepted, and its errors and retries.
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

test('Create Branch offers to replace an existing branch on collision via force-delete then retry', async () => {
  const { runCalls } = setup({
    confirm: () => true,
    runGitGraphAction: ({ actionId }, n) => (actionId === 'createBranch' && n === 1 ? { error: "fatal: A branch named 'x' already exists." } : { ok: true }),
  });
  const promise = dialogs.gitGraphShowCreateBranchDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-createbranch-name').value = 'x';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(
    runCalls.map((c) => c.actionId),
    ['createBranch', 'deleteBranch', 'createBranch'],
  );
  assert.equal(runCalls[1].params.forceDelete, true);
});

// --- Delete Branch not-fully-merged retry ---

test('Delete Branch offers a one-click force-delete retry when git reports the branch is not fully merged', async () => {
  const { runCalls } = setup({
    confirm: () => true,
    runGitGraphAction: (_, n) => (n === 1 ? { error: "error: The branch 'x' is not fully merged." } : { ok: true }),
  });
  const promise = dialogs.gitGraphShowDeleteBranchDialog({ projectId: 'p', folderPath: '/r', name: 'x' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.deepEqual(
    runCalls.map((c) => c.params.forceDelete),
    [false, true],
  );
  assert.deepEqual(result, { ok: true });
});

test('Delete Branch does not retry when the user declines the force-delete offer', async () => {
  const { runCalls } = setup({
    confirm: () => false,
    runGitGraphAction: () => ({ error: "error: The branch 'x' is not fully merged." }),
  });
  dialogs.gitGraphShowDeleteBranchDialog({ projectId: 'p', folderPath: '/r', name: 'x' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await Promise.resolve();
  assert.equal(runCalls.length, 1);
});

// --- Multi-remote push (Push Branch / Push Tag) ---

test('Push Branch calls pushBranch once per selected remote and refreshes once after they all resolve', async () => {
  const { runCalls } = setup();
  let refreshed = 0;
  const promise = dialogs.gitGraphShowPushBranchDialog({ projectId: 'p', folderPath: '/r', name: 'feature', remotes: [{ name: 'origin' }, { name: 'upstream' }], refresh: () => refreshed++ });
  const dialog = openDialogNode();
  for (const el of dialog.querySelectorAll('.gg-pushbranch-remote')) el.checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(
    runCalls.map((c) => c.actionId),
    ['pushBranch', 'pushBranch'],
  );
  assert.deepEqual(runCalls.map((c) => c.params.remotes[0]).sort(), ['origin', 'upstream']);
  assert.equal(refreshed, 1);
});

test('Push Branch requires at least one selected remote', async () => {
  const { runCalls } = setup();
  dialogs.gitGraphShowPushBranchDialog({ projectId: 'p', folderPath: '/r', name: 'feature', remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  dialog.querySelector('.gg-pushbranch-remote').checked = false;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await Promise.resolve();
  assert.equal(runCalls.length, 0);
  assert.equal(dialog.querySelector('.gg-dialog-error').hidden, false);
});

test('Push Tag defaults to origin when multiple remotes exist and calls pushTag per selected remote', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowPushTagDialog({ projectId: 'p', folderPath: '/r', name: 'v1', remotes: [{ name: 'upstream' }, { name: 'origin' }] });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelectorAll('.gg-pushtag-remote:checked').length, 1);
  assert.equal(dialog.querySelectorAll('.gg-pushtag-remote:checked')[0].value, 'origin');
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'pushTag', params: { tagName: 'v1', remotes: ['origin'] } }]);
});

test('Push Tag disables the dialog with a spinner while it pushes, then shows the error and allows a retry', async () => {
  let finishPush;
  let attempt = 0;
  const { runCalls } = setup({
    runGitGraphAction: () => {
      attempt += 1;
      if (attempt === 1)
        return new Promise((resolve) => {
          finishPush = () => resolve({ error: 'fatal: could not read from remote' });
        });
      return { ok: true };
    },
  });
  const promise = dialogs.gitGraphShowPushTagDialog({ projectId: 'p', folderPath: '/r', name: 'v1', remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  const primary = dialog.querySelector('.gg-dialog-primary');
  const remote = dialog.querySelector('.gg-pushtag-remote');
  primary.onclick();
  await flushAsync();
  // Pushing: everything disabled, a spinner on the button, Escape and a second click ignored.
  assert.equal(dialog.getAttribute('aria-busy'), 'true');
  assert.equal(primary.disabled, true);
  assert.equal(remote.disabled, true);
  assert.equal(dialog.querySelector('.gg-dialog-cancel').disabled, true);
  assert.ok(primary.querySelector('.gg-dialog-spinner'));
  global.document._dispatchKeydown({ key: 'Escape' });
  primary.onclick();
  assert.equal(runCalls.length, 1);
  assert.ok(global.document.body.children.length > 0, 'the dialog is still open');
  // The push fails: the error shows and the dialog can be used again.
  finishPush();
  await flushAsync();
  assert.equal(dialog.getAttribute('aria-busy'), 'false');
  assert.equal(primary.disabled, false);
  assert.equal(remote.disabled, false);
  assert.equal(primary.querySelector('.gg-dialog-spinner'), null);
  assert.equal(primary.textContent, 'Push Tag');
  assert.match(dialog.querySelector('.gg-dialog-error').textContent, /could not read from remote/);
  // A retry pushes again and closes the dialog.
  primary.onclick();
  const result = await promise;
  assert.deepEqual(result, { ok: true });
  assert.equal(runCalls.length, 2);
});

test('Add Tag keeps a field the type disables disabled after a failed push, and a retry only pushes', async () => {
  let pushes = 0;
  const { runCalls } = setup({
    runGitGraphAction: ({ actionId }) => {
      if (actionId === 'pushTag') {
        pushes += 1;
        return pushes === 1 ? { error: 'rejected' } : { ok: true };
      }
      return { ok: true };
    },
  });
  const promise = dialogs.gitGraphShowAddTagDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-addtag-name').value = 'v2';
  dialog.querySelector('#gg-addtag-push').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await flushAsync();
  assert.match(dialog.querySelector('.gg-dialog-error').textContent, /The tag v2 was created, but pushing it failed:\nrejected/);
  // Lightweight: the message stays disabled once the dialog is enabled again.
  assert.equal(dialog.querySelector('#gg-addtag-message').disabled, true);
  assert.equal(dialog.querySelector('#gg-addtag-name').disabled, false);
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(
    runCalls.map((c) => c.actionId),
    ['addTag', 'pushTag', 'pushTag'],
  );
});

// --- Checkout Commit: detached-HEAD warning + session "Always Accept" ---

test('Checkout Commit shows the detached-HEAD warning and calls checkoutCommit on confirm', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCheckoutCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 'h123' });
  const dialog = openDialogNode();
  assert.match(dialog.querySelector('.gg-dialog-body').textContent, /detached HEAD/);
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'checkoutCommit', params: { commit: 'h' } }]);
});

test("Checkout Commit's Always Accept skips the dialog on every subsequent call this session, scoped per (project, repo)", async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowCheckoutCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h1' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-checkoutcommit-always').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;

  await dialogs.gitGraphShowCheckoutCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h2' });
  assert.deepEqual(
    runCalls.map((c) => c.params.commit),
    ['h1', 'h2'],
  );
  // A different repo under the same project never had "Always Accept" set, so it still confirms.
  const otherRepoPromise = dialogs.gitGraphShowCheckoutCommitDialog({ projectId: 'p', folderPath: '/other', commitHash: 'h3' });
  assert.notEqual(openDialogNode().tag, undefined);
  global.document._dispatchKeydown({ key: 'Escape' });
  await otherRepoPromise;
});

// --- Destructive confirmations (Confirm×2) ---

test('a Hard reset asks for an extra confirmation before running, and skips the action when declined', async () => {
  const { runCalls } = setup({ confirm: () => false });
  dialogs.gitGraphShowResetToCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', currentBranch: 'main' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-resettocommit-mode').value = 'hard';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await Promise.resolve();
  assert.equal(runCalls.length, 0);
});

test('a Hard reset proceeds once the extra confirmation is accepted', async () => {
  const { runCalls } = setup({ confirm: () => true });
  const promise = dialogs.gitGraphShowResetToCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', currentBranch: 'main' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-resettocommit-mode').value = 'hard';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'resetToCommit', params: { commit: 'h', mode: 'hard' } }]);
});

test('a forced push, with a lease or not, asks for an extra confirmation, and pushes nothing when declined', async () => {
  for (const force of ['force', 'lease']) {
    const push = () => {
      const answer = dialogs.gitGraphShowPushBranchDialog({ projectId: 'p', folderPath: '/r', name: 'feature', remotes: [{ name: 'origin' }] });
      const dialog = openDialogNode();
      dialog.querySelector('#gg-pushbranch-force').value = force;
      dialog.querySelector('.gg-dialog-primary').onclick();
      return answer;
    };
    const declined = setup({ confirm: () => false });
    push();
    await flushAsync();
    assert.deepEqual(declined.runCalls, [], force);
    const accepted = setup({ confirm: () => true });
    await push();
    assert.deepEqual(accepted.runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'pushBranch', params: { branch: 'feature', remotes: ['origin'], setUpstream: true, force } }]);
  }
});

test('Drop Commit and Drop Stash both run their action directly (the dialog itself is the confirmation)', async () => {
  const { runCalls } = setup();
  const dropCommit = dialogs.gitGraphShowDropCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 'h1' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await dropCommit;
  const dropStash = dialogs.gitGraphShowDropStashDialog({ projectId: 'p', folderPath: '/r', stashRef: 'stash@{0}' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await dropStash;
  assert.deepEqual(
    runCalls.map((c) => c.actionId),
    ['dropCommit', 'stashDrop'],
  );
});

// --- rebaseInteractive: no ref/upstream value is ever written to a PTY/terminal call ---

test('Launch Interactive Rebase calls rebaseInteractive (not rebase) and never invokes a terminal-launch/PTY-write function', async () => {
  const { runCalls } = setup();
  const terminalCalls = [];
  global.launchTerminalSession = (...args) => terminalCalls.push(args);
  global.openRawTerminalSession = (...args) => terminalCalls.push(args);
  const promise = dialogs.gitGraphShowRebaseDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', upstream: 'origin/main', upstreamLabel: 'origin/main' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-rebase-interactive').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'rebaseInteractive', params: { upstream: 'origin/main', refType: undefined, remote: undefined } }]);
  assert.equal(terminalCalls.length, 0);
  delete global.launchTerminalSession;
  delete global.openRawTerminalSession;
});

test('a non-interactive Rebase calls the rebase action with ignoreDate and upstream', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowRebaseDialog({ projectId: 'p', folderPath: '/r', currentBranch: 'main', upstream: 'origin/main', upstreamLabel: 'origin/main' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'rebase', params: { upstream: 'origin/main', refType: undefined, remote: undefined, ignoreDate: true } }]);
});

// --- View Details (annotated tag) is read-only: no action call, single Close button ---

test('View Details has no Cancel button (Close only) and never calls any action', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowTagDetailsDialog({ tag: { name: 'v1', tagger: 'A', email: 'a@example.com', date: 'today', objectHash: 'obj', commitHash: 'c', message: 'hello' } });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('.gg-dialog-cancel'), null);
  assert.match(dialog.querySelector('.gg-dialog-body').textContent, /v1/);
  dialog.querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.equal(result, null);
  assert.equal(runCalls.length, 0);
});

// --- Reset File to this Revision (bonus dialog for the file menu) ---

test('Reset File to this Revision calls resetFileToRevision with the commit and relative path', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowResetFileToRevisionDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: 'h1', relativePath: 'src/a.js' });
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'resetFileToRevision', params: { commit: 'h', relPath: 'src/a.js' } }]);
});

// --- refresh callback ---

test('refresh is called once on a successful mutating action and never on failure', async () => {
  let refreshedOk = 0;
  setup({ runGitGraphAction: () => ({ ok: true }) });
  await dialogs.gitGraphRunDialogAction({ projectId: 'p', folderPath: '/r', refresh: () => refreshedOk++ }, 'stashPush', {});
  assert.equal(refreshedOk, 1);

  let refreshedFail = 0;
  const failParams = { projectId: 'p', folderPath: '/r', refresh: () => refreshedFail++ };
  global.window.api.runGitGraphAction = async () => ({ error: 'boom' });
  await dialogs.gitGraphRunDialogAction(failParams, 'stashPush', {});
  assert.equal(refreshedFail, 0);
});

// --- Repository Settings Widget — Remotes management ---

test('Add Remote validates the name and calls addRemote with name/url', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowAddRemoteDialog({ projectId: 'p', folderPath: '/r' });
  const dialog = openDialogNode();
  dialog.querySelector('#gg-addremote-name').value = 'up stream'; // contains a space — invalid
  dialog.querySelector('.gg-dialog-primary').onclick();
  await flushAsync();
  assert.equal(runCalls.length, 0, 'an invalid name must never reach the action layer');
  assert.match(dialog.querySelector('.gg-dialog-error').textContent, /can only contain/);

  dialog.querySelector('#gg-addremote-name').value = 'upstream';
  dialog.querySelector('#gg-addremote-url').value = 'https://example.com/x/y.git';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'addRemote', params: { name: 'upstream', url: 'https://example.com/x/y.git' } }]);
});

test('Edit Remote pre-fills the current name/url and calls editRemote with oldName/newName/url', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowEditRemoteDialog({ projectId: 'p', folderPath: '/r' }, { name: 'origin', url: 'https://old/repo.git' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-editremote-name').value, 'origin');
  assert.equal(dialog.querySelector('#gg-editremote-url').value, 'https://old/repo.git');
  dialog.querySelector('#gg-editremote-url').value = 'https://new/repo.git';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'editRemote', params: { oldName: 'origin', newName: 'origin', url: 'https://new/repo.git' } }]);
});

test('Delete Remote is a danger-styled confirmation that calls deleteRemote', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowDeleteRemoteDialog({ projectId: 'p', folderPath: '/r' }, { name: 'origin' });
  const dialog = openDialogNode();
  assert.match(dialog.querySelector('.gg-dialog-body').textContent, /origin/);
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'deleteRemote', params: { name: 'origin' } }]);
});

test('Fetch Remote defaults Prune/Prune Tags to unchecked, matching the documented default, and calls fetchRemote', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowFetchRemoteDialog({ projectId: 'p', folderPath: '/r' }, { name: 'origin' });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-fetchremote-prune').checked, false);
  assert.equal(dialog.querySelector('#gg-fetchremote-prunetags').checked, false);
  dialog.querySelector('#gg-fetchremote-prune').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'fetchRemote', params: { remote: 'origin', prune: true, pruneTags: false } }]);
});

// --- Repository Settings Widget — User Details ---

test('gitGraphDiffUserDetailsField: unchanged is untouched, cleared is unset, changed is set', () => {
  assert.equal(dialogs.gitGraphDiffUserDetailsField('Alice', 'Alice'), undefined);
  assert.equal(dialogs.gitGraphDiffUserDetailsField('Alice', ''), null);
  assert.equal(dialogs.gitGraphDiffUserDetailsField('', ''), undefined, 'an already-empty field left empty is untouched, not unset again');
  assert.equal(dialogs.gitGraphDiffUserDetailsField(null, ''), undefined);
  assert.equal(dialogs.gitGraphDiffUserDetailsField('Alice', 'Bob'), 'Bob');
});

test("User Details shows the global value as the local field's placeholder when there is no local override", async () => {
  setup();
  const current = { local: { name: null, email: null }, global: { name: 'Global Name', email: 'global@example.com' } };
  dialogs.gitGraphShowUserDetailsDialog({ projectId: 'p', folderPath: '/r' }, current);
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-userdetails-local-name').getAttribute('placeholder'), 'Global Name');
  assert.equal(dialog.querySelector('#gg-userdetails-local-name').value, '');
});

test('User Details only calls setUserDetails for the scope(s) that actually changed', async () => {
  const { runCalls } = setup();
  const current = { local: { name: 'Old Local', email: 'old-local@example.com' }, global: { name: 'Old Global', email: 'old-global@example.com' } };
  const promise = dialogs.gitGraphShowUserDetailsDialog({ projectId: 'p', folderPath: '/r' }, current);
  const dialog = openDialogNode();
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a made-up git user name typed into a dialog by this test
  dialog.querySelector('#gg-userdetails-local-name').value = 'New Local';
  // Global fields left exactly as pre-filled.
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'setUserDetails', params: { global: false, name: 'New Local' } }]);
});

test('User Details clearing a local override sends an explicit unset (null), not an empty string', async () => {
  const { runCalls } = setup();
  const current = { local: { name: 'Old Local', email: null }, global: { name: 'Old Global', email: null } };
  const promise = dialogs.gitGraphShowUserDetailsDialog({ projectId: 'p', folderPath: '/r' }, current);
  const dialog = openDialogNode();
  dialog.querySelector('#gg-userdetails-local-name').value = '';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'setUserDetails', params: { global: false, name: null } }]);
});

test('User Details with nothing changed in either scope resolves null without calling any action', async () => {
  const { runCalls } = setup();
  const current = { local: { name: 'Same', email: 'same@example.com' }, global: { name: 'Same Global', email: 'sg@example.com' } };
  const promise = dialogs.gitGraphShowUserDetailsDialog({ projectId: 'p', folderPath: '/r' }, current);
  openDialogNode().querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.equal(result, null);
  assert.equal(runCalls.length, 0);
});
