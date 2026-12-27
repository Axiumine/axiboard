// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph dialogs: Commit Staged Changes.
const srcPaths = require('../testing/paths');
const { collectText, setup, flushAsync, openDialogNode, GG_XSS_PAYLOAD } = require('./helpers/git-graph-dialogs-rig');
const test = require('node:test');
const assert = require('node:assert/strict');

// --- The module under test ---
//
// escapeHtml/escapeAttr are the real ui/utils functions the module imports (a
// security test here must fail the moment the real escaping logic regresses):
// escapeHtml builds a div, sets its textContent and reads its innerHTML, which
// the fake DOM below answers for a div that holds only text.
const dialogs = require(srcPaths.file('src/renderer/views/git-graph/dialogs/dialogs.ts'));

// --- Commit Staged Changes (git-commit-dialog.js), over the same dialog scaffold ---

// The TypeScript module asks for the page's gitGraphOpenDialog at call time (page-deps.ts)
// (setup() makes a new window each time) and keeps its drafts and input actions to
// itself, so each dialog gets a fresh copy of the module, which empties both.
const commitDialogPath = srcPaths.file('src/renderer/views/git-changes/commit-dialog');

function loadCommitDialog() {
  delete require.cache[require.resolve(commitDialogPath)];
  return require(commitDialogPath);
}
let commitDialog = loadCommitDialog();

const STAGED_REPO = {
  path: '/r',
  git: true,
  branch: 'main',
  detached: false,
  head: 'abc1234',
  changes: [
    { path: 'a.txt', status: 'modified', indexStatus: 'M', worktreeStatus: ' ' },
    { path: 'new.txt', status: 'added', indexStatus: 'A', worktreeStatus: 'M' },
    { path: 'u.txt', status: 'untracked', indexStatus: '?', worktreeStatus: '?' },
    { path: 'edit.txt', status: 'modified', indexStatus: ' ', worktreeStatus: 'M' },
    { path: 'both.txt', status: 'conflicted', indexStatus: 'U', worktreeStatus: 'U' },
  ],
};

function openCommit({ repo = STAGED_REPO, commit, keepModule = false } = {}) {
  const { runCalls } = setup({ runGitGraphAction: commit });
  const cancelled = [];
  global.window.api.getProjectGitInfo = async () => ({ ok: true, repositories: [repo] });
  global.window.api.cancelGitGraphAction = async (...args) => {
    cancelled.push(args);
  };
  global.window.gitGraphOpenDialog = dialogs.gitGraphOpenDialog;
  // The views that read the repository again after a commit are not in this fake page.
  global.window.gitGraphRefreshAfterCommit = () => {};
  global.window.gitChangesRefreshAfterCommit = () => {};
  // The toast is React now; in this fake DOM a stand-in puts the same line in the body.
  global.window.gitCommitToastStandIn = (text) => {
    const toast = global.document.createElement('div');
    toast.className = 'git-commit-toast';
    toast.textContent = text;
    global.document.body.appendChild(toast);
  };
  // escapeHtml of the module reads innerHTML of a div: the fake DOM answers it with the escaped text.
  const createElement = global.document.createElement;
  global.document.createElement = (tag) => {
    const node = createElement(tag);
    const own = Object.getOwnPropertyDescriptor(node, 'innerHTML');
    Object.defineProperty(node, 'innerHTML', {
      get() {
        return collectText(node).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      },
      set(html) {
        own.set.call(node, html);
      },
      configurable: true,
    });
    return node;
  };
  if (!keepModule) commitDialog = loadCommitDialog();
  const promise = commitDialog.openCommitDialog({ projectId: 'p', repoPath: repo.path });
  const dialog = openDialogNode();
  const input = dialog.querySelector('#git-commit-message');
  return {
    runCalls,
    cancelled,
    promise,
    dialog,
    input,
    primary: dialog.querySelector('.gg-dialog-primary'),
    error: dialog.querySelector('.gg-dialog-error'),
    type(text) {
      input.value = text;
      input.oninput();
    },
    key(evt) {
      global.document._dispatchKeydown(evt);
    },
    open: () => global.document.body.querySelector('.gg-dialog-overlay') !== null,
  };
}

const ctrlEnter = { key: 'Enter', ctrlKey: true, target: { tagName: 'TEXTAREA' } };

test('Commit shows the branch and the staged files, and waits for a message', async () => {
  const ui = openCommit();
  await flushAsync();
  assert.equal(ui.dialog.querySelector('.git-commit-branch').textContent, 'Branch: main');
  assert.equal(ui.dialog.querySelector('.git-commit-count').textContent, '2 staged files');
  assert.equal(ui.dialog.querySelector('.git-commit-detached').hidden, true);
  assert.equal(ui.primary.disabled, true);
  ui.type('  \n ');
  assert.equal(ui.primary.disabled, true);
  ui.key(ctrlEnter);
  await flushAsync();
  assert.equal(ui.runCalls.length, 0, 'nothing runs while the message is empty');
  ui.type('Subject');
  assert.equal(ui.primary.disabled, false);
});

test('Ctrl+Enter commits, a plain Enter does not; success closes the dialog', async () => {
  const ui = openCommit({ commit: () => ({ ok: true, hash: 'f'.repeat(40), branch: 'main' }) });
  await flushAsync();
  ui.type('Subject\n\nBody');
  ui.key({ key: 'Enter', target: { tagName: 'TEXTAREA' } });
  ui.key({ key: 'Enter', target: { tagName: 'BUTTON' } });
  await flushAsync();
  assert.equal(ui.runCalls.length, 0);
  ui.key(ctrlEnter);
  const result = await ui.promise;
  assert.equal(result.hash, 'f'.repeat(40));
  assert.deepEqual(ui.runCalls, [{ projectId: 'p', folderPath: '/r', actionId: 'commitStaged', params: { message: 'Subject\n\nBody', expectedBranch: 'main' } }]);
  assert.equal(ui.open(), false);
  commitDialog.openCommitDialog({ projectId: 'p', repoPath: '/r' });
  assert.equal(openDialogNode().querySelector('#git-commit-message').value, '', 'no draft is left');
  assert.match(global.document.body.querySelector('.git-commit-toast').textContent, /^Committed ffffffff to main: Subject$/);
});

test("a failed commit stays open with git's own words and the message as typed", async () => {
  const ui = openCommit({ commit: () => ({ error: 'pre-commit: <b>2 problems</b>' }) });
  await flushAsync();
  ui.type('Keep me');
  ui.primary.onclick();
  await flushAsync();
  assert.equal(ui.open(), true);
  assert.equal(ui.error.hidden, false);
  assert.equal(ui.error.textContent, 'pre-commit: <b>2 problems</b>');
  assert.equal(ui.input.value, 'Keep me');
  assert.equal(ui.input.disabled, false);
  assert.equal(ui.primary.disabled, false);
});

test('a detached HEAD is warned about, and Commit stays off with nothing staged', async () => {
  const ui = openCommit({ repo: { ...STAGED_REPO, branch: '', detached: true, changes: [] } });
  await flushAsync();
  assert.equal(ui.dialog.querySelector('.git-commit-branch').textContent, 'Branch: detached HEAD at abc1234');
  assert.equal(ui.dialog.querySelector('.git-commit-detached').hidden, false);
  assert.equal(ui.dialog.querySelector('.git-commit-count').textContent, 'No staged files');
  ui.type('x');
  assert.equal(ui.primary.disabled, true);
});

test('Escape cancels without committing, and the typed message is there next time', async () => {
  const ui = openCommit();
  await flushAsync();
  ui.type('half written');
  ui.key({ key: 'Escape' });
  assert.equal(await ui.promise, null);
  assert.equal(ui.runCalls.length, 0);
  assert.equal(ui.open(), false);
  commitDialog.openCommitDialog({ projectId: 'p', repoPath: '/r' });
  assert.equal(openDialogNode().querySelector('#git-commit-message').value, 'half written');
});

test('while a commit runs, Cancel and Escape stop it instead of closing the dialog', async () => {
  let finish;
  const ui = openCommit({
    commit: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  await flushAsync();
  ui.type('slow');
  ui.primary.onclick();
  const cancel = ui.dialog.querySelector('.gg-dialog-cancel');
  assert.equal(cancel.disabled, false);
  assert.equal(ui.input.disabled, true);
  cancel.onclick();
  ui.key({ key: 'Escape' });
  assert.deepEqual(ui.cancelled, [
    ['p', '/r', 'commitStaged'],
    ['p', '/r', 'commitStaged'],
  ]);
  finish({ error: 'git-graph: "commitStaged" was cancelled' });
  await flushAsync();
  assert.equal(ui.open(), true);
  assert.equal(ui.error.textContent, 'The commit was cancelled.');
});

test('an input action sits beside the message and writes it through setMessage', async () => {
  let context;
  commitDialog = loadCommitDialog();
  commitDialog.registerCommitInputAction((ctx) => {
    context = ctx;
    const button = global.document.createElement('button');
    button.className = 'test-input-action';
    return button;
  });
  try {
    const ui = openCommit({ keepModule: true });
    assert.ok(ui.dialog.querySelector('.git-commit-input-actions').querySelector('.test-input-action'));
    const ready = await context.ready;
    assert.deepEqual(
      ready.stagedFiles.map((file) => file.path),
      ['a.txt', 'new.txt'],
    );
    context.setMessage('Generated subject');
    assert.equal(ui.input.value, 'Generated subject');
    assert.equal(context.getMessage(), 'Generated subject');
    assert.equal(ui.primary.disabled, false);
  } finally {
    commitDialog = loadCommitDialog();
  }
});

test("Commit escapes the repository's folder name", () => {
  const ui = openCommit({ repo: { ...STAGED_REPO, path: `/x/${GG_XSS_PAYLOAD.replace(/\//g, '')}` } });
  assert.equal(ui.dialog.querySelector('img'), null);
});
