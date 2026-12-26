// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph dialogs: issue links, pull request config, trust, and escaping of hostile names.
const srcPaths = require('../testing/paths');
const { setup, flushAsync, openDialogNode, GG_XSS_PAYLOAD } = require('../testing/git-graph-dialogs-rig');
const test = require('node:test');
const assert = require('node:assert/strict');

// --- The module under test ---
//
// escapeHtml/escapeAttr are the real ui/utils functions the module imports (a
// security test here must fail the moment the real escaping logic regresses):
// escapeHtml builds a div, sets its textContent and reads its innerHTML, which
// the fake DOM below answers for a div that holds only text.
const dialogs = require(srcPaths.file('src/renderer/views/git-graph/dialogs/dialogs.ts'));

// --- Repository Settings Widget — Issue Linking: pure config, no action call ---

test('gitGraphGuessIssueRegex prefers a plain #123 convention over a JIRA-style key', () => {
  assert.equal(dialogs.gitGraphGuessIssueRegex(['fix #42', 'PROJ-7: something']), '#(\\d+)');
  assert.equal(dialogs.gitGraphGuessIssueRegex(['PROJ-7: something', 'ABC-99: other']), '([A-Z][A-Z0-9]+-\\d+)');
  assert.equal(dialogs.gitGraphGuessIssueRegex(['just a plain message']), '');
});

test('Issue Linking auto-prefills an empty Issue Regex from sample subjects but never overwrites an existing one', async () => {
  setup();
  dialogs.gitGraphShowIssueLinkingDialog({ projectId: 'p', folderPath: '/r', sampleSubjects: ['fix #42'] }, {});
  assert.equal(openDialogNode().querySelector('#gg-issuelinking-regex').value, '#(\\d+)');

  dialogs.gitGraphShowIssueLinkingDialog({ projectId: 'p', folderPath: '/r', sampleSubjects: ['fix #42'] }, { regex: 'EXISTING-(\\d+)' });
  assert.equal(openDialogNode().querySelector('#gg-issuelinking-regex').value, 'EXISTING-(\\d+)');
});

test('Issue Linking resolves the new config and never calls runGitGraphAction', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowIssueLinkingDialog({ projectId: 'p', folderPath: '/r' }, {});
  const dialog = openDialogNode();
  dialog.querySelector('#gg-issuelinking-regex').value = '#(\\d+)';
  dialog.querySelector('#gg-issuelinking-url').value = 'https://example.com/issues/$1';
  dialog.querySelector('#gg-issuelinking-global').checked = true;
  dialog.querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.deepEqual(result, { regex: '#(\\d+)', url: 'https://example.com/issues/$1', useGlobally: true });
  assert.equal(runCalls.length, 0);
});

test('Issue Linking rejects an invalid regular expression before resolving', async () => {
  setup();
  const promise = dialogs.gitGraphShowIssueLinkingDialog({ projectId: 'p', folderPath: '/r' }, {});
  const dialog = openDialogNode();
  dialog.querySelector('#gg-issuelinking-regex').value = '(unclosed';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await flushAsync();
  assert.match(dialog.querySelector('.gg-dialog-error').textContent, /not a valid regular expression/);
  dialog.querySelector('#gg-issuelinking-regex').value = '';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
});

// --- Repository Settings Widget — Pull Request Creation config: pure config ---

test('Pull Request Config resolves provider/remotes/destBranch and never calls runGitGraphAction', async () => {
  const { runCalls } = setup();
  const ctx = { projectId: 'p', folderPath: '/r', remotes: [{ name: 'origin' }, { name: 'fork' }], defaultBranch: 'main' };
  const promise = dialogs.gitGraphShowPullRequestConfigDialog(ctx, {});
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('#gg-prconfig-destbranch').value, 'main');
  dialog.querySelector('#gg-prconfig-sourceremote').value = 'fork';
  dialog.querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.equal(result.kind, 'github');
  assert.equal(result.sourceRemote, 'fork');
  assert.equal(result.destBranch, 'main');
  assert.equal(runCalls.length, 0);
});

test('Pull Request Config: choosing Custom requires picking a configured custom provider', async () => {
  setup();
  const ctx = { projectId: 'p', folderPath: '/r', remotes: [{ name: 'origin' }], customProviders: [{ name: 'MyGitea', templateUrl: 'https://gitea.example/$1/$2' }] };
  const promise = dialogs.gitGraphShowPullRequestConfigDialog(ctx, {});
  const dialog = openDialogNode();
  dialog.querySelector('#gg-prconfig-provider').value = 'custom';
  dialog.querySelector('.gg-dialog-primary').onclick();
  await flushAsync();
  assert.match(dialog.querySelector('.gg-dialog-error').textContent, /Select a custom provider/);

  dialog.querySelector('#gg-prconfig-customname').value = 'MyGitea';
  dialog.querySelector('.gg-dialog-primary').onclick();
  const result = await promise;
  assert.equal(result.kind, 'custom');
  assert.equal(result.name, 'MyGitea');
  assert.equal(result.templateUrl, 'https://gitea.example/$1/$2');
});

// --- Trust prompt for a repo-committed .axiboard-git-graph.json ---

test('gitGraphSummarizeTrustFields lists only the fields actually present in the untrusted config', () => {
  assert.deepEqual(dialogs.gitGraphSummarizeTrustFields({}), []);
  assert.deepEqual(
    dialogs.gitGraphSummarizeTrustFields({ customDisplayName: 'Shared', issueLinking: { regex: '#(\\d+)', url: 'https://x/$1' } }),
    ['Display name: Shared', 'Issue Linking: #(\\d+) → https://x/$1'],
  );
});

test('Trust Repo Config resolves true on Trust and Apply, false on Not Now / Escape', async () => {
  setup();
  const trusted = dialogs.gitGraphShowTrustRepoConfigDialog({ projectId: 'p', folderPath: '/r' }, { customDisplayName: 'Shared config' });
  const dialog1 = openDialogNode();
  assert.match(dialog1.querySelector('.gg-dialog-body').textContent, /Shared config/);
  dialog1.querySelector('.gg-dialog-primary').onclick();
  assert.equal(await trusted, true);

  const declined = dialogs.gitGraphShowTrustRepoConfigDialog({ projectId: 'p', folderPath: '/r' }, {});
  openDialogNode().querySelector('.gg-dialog-cancel').onclick();
  assert.equal(await declined, false);

  const escaped = dialogs.gitGraphShowTrustRepoConfigDialog({ projectId: 'p', folderPath: '/r' }, {});
  global.document._dispatchKeydown({ key: 'Escape' });
  assert.equal(await escaped, false);
});

function assertBodyEscaped(dialog) {
  assert.equal(dialog.querySelector('img'), null, 'a live element must never be created from repo-controlled text');
  assert.equal(dialog.querySelector('[onerror]'), null);
  assert.match(dialog.querySelector('.gg-dialog-body').textContent, /onerror=alert\(1\)/);
}

test('Drop Commit escapes an attacker-controlled commit short-hash', async () => {
  setup();
  dialogs.gitGraphShowDropCommitDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: GG_XSS_PAYLOAD });
  assertBodyEscaped(openDialogNode());
});

test('Reset File to this Revision escapes an attacker-controlled relative path and commit short-hash', async () => {
  setup();
  dialogs.gitGraphShowResetFileToRevisionDialog({ projectId: 'p', folderPath: '/r', commitHash: 'h', commitShortHash: GG_XSS_PAYLOAD, relativePath: GG_XSS_PAYLOAD });
  assertBodyEscaped(openDialogNode());
});

test('Drop Stash escapes an attacker-controlled stash message', async () => {
  setup();
  dialogs.gitGraphShowDropStashDialog({ projectId: 'p', folderPath: '/r', stashRef: 'stash@{0}', stashLabel: GG_XSS_PAYLOAD });
  assertBodyEscaped(openDialogNode());
});

test('Delete Remote Branch escapes an attacker-controlled remote and branch short-name, and calls deleteRemoteBranch', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowDeleteRemoteBranchDialog({ projectId: 'p', folderPath: '/r', remote: GG_XSS_PAYLOAD, shortName: GG_XSS_PAYLOAD });
  const dialog = openDialogNode();
  assertBodyEscaped(dialog);
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'deleteRemoteBranch', params: { remote: GG_XSS_PAYLOAD, shortName: GG_XSS_PAYLOAD } }]);
});

test('Delete Tag escapes an attacker-controlled tag name, and calls deleteTag', async () => {
  const { runCalls } = setup();
  const promise = dialogs.gitGraphShowDeleteTagDialog({ projectId: 'p', folderPath: '/r', name: GG_XSS_PAYLOAD, remoteMatches: [] });
  const dialog = openDialogNode();
  assertBodyEscaped(dialog);
  dialog.querySelector('.gg-dialog-primary').onclick();
  await promise;
  assert.deepEqual(runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'deleteTag', params: { name: GG_XSS_PAYLOAD, deleteOnRemotes: [] } }]);
});

test('Delete Remote (already covered) and every dialog title also escape, via gitGraphOpenDialog\'s own escapeHtml(title)', async () => {
  setup();
  dialogs.gitGraphShowPushTagDialog({ projectId: 'p', folderPath: '/r', name: GG_XSS_PAYLOAD, remotes: [{ name: 'origin' }] });
  const dialog = openDialogNode();
  assert.equal(dialog.querySelector('img'), null);
  assert.match(dialog.querySelector('h3').textContent, /onerror=alert\(1\)/);
});
