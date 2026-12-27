// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab: editing a file in the tab, conflicts, the panel of a diff and Commit.
const srcPaths = require('../testing/paths');
// R23g: the editor, marked and DOMPurify are the names on the test's window: the registry the modules ask reads them there.
require('../testing/page-names/app/page-vendors-window.ts');
const { skip, loadContext, change, plain, porcelain, repoOf, openTab, onlyApi, rowsOf, rowByKey, click, apiCalls } = require('./helpers/project-git-view-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MODEL = srcPaths.file('src/renderer/views/git-changes/changes-model.ts');
const model = require(MODEL);

const labels = (items) => plain(items.map((item) => (item.sep ? '—' : item.label)));

// --- Discard and .gitignore: row buttons, right-click menu, confirmation ---

const ICONS = { plus: '+', minus: '-', discard: 'x' };

test('the row menu offers Discard in Changes and the .gitignore entry that fits the file or folder', { skip }, async () => {
  const changes = [porcelain('src/a.js', ' M'), porcelain('src/new.txt', '??'), porcelain('b.js', 'M ')];
  const tab = await openTab({ changes });
  const { rowMenuItems } = tab.mods.store;
  const repo = tab.repo();
  const menu = (side, target) => labels(rowMenuItems(tab.store, repo, { side, target }, ICONS));
  assert.deepEqual(menu('unstaged', { path: 'src/new.txt', dir: false }), ['Stage Changes', 'Discard Changes…', '—', 'Add to .gitignore']);
  assert.deepEqual(menu('unstaged', { path: 'src/a.js', dir: false }), ['Stage Changes', 'Discard Changes…', '—', 'Add to .gitignore and Remove from Git…']);
  assert.deepEqual(menu('unstaged', { path: 'src', dir: true }), ['Stage Changes', 'Discard Changes…', '—', 'Add to .gitignore', 'Add to .gitignore and Remove from Git…']);
  assert.deepEqual(menu('staged', { path: 'b.js', dir: false }), ['Unstage Changes', '—', 'Add to .gitignore and Remove from Git…']);

  // An older main process: staging only.
  onlyApi(tab.win, { stageProjectGitFiles: async () => ({ ok: true }) });
  assert.deepEqual(menu('unstaged', { path: 'src', dir: true }), ['Stage Changes']);
  await tab.env.unmount();
});

test('Changes rows, its folders and its heading get a Discard button; Staged Changes does not', { skip }, async () => {
  const tab = await openTab({
    changes: [porcelain('src/a.js', ' M'), porcelain('lib/b.js', 'M ')],
    setup: (win) => win.localStorage.setItem('gitChangesView', 'tree'),
  });
  const html = (el) => String(el.innerHTML || '');
  const groups = [...tab.body.querySelectorAll('.git-file-group')];
  assert.deepEqual(
    groups.map((el) => html(el).includes('data-act="discard-all"')),
    [false, true],
  );
  const folders = [...tab.body.querySelectorAll('.git-folder-row')];
  assert.deepEqual(
    folders.map((el) => [el.dataset.key, html(el).includes('data-act="discard"')]),
    [
      ['staged/lib', false],
      ['unstaged/src', true],
    ],
  );
  const files = rowsOf(tab.body);
  assert.deepEqual(
    files.map((el) => html(el).includes('data-act="discard"')),
    [false, true],
  );
  await tab.env.unmount();
});

test('Discard asks first, then discards exactly the files it counted', { skip }, async () => {
  const changes = [porcelain('src/a.js', ' M'), porcelain('src/new.txt', '??'), porcelain('srcx/c.js', ' M')];
  const tab = await openTab({ changes });
  const questions = [];
  tab.win.gitChangesConfirm = async (question) => {
    questions.push(plain(question));
    return false;
  };
  tab.env.fake.take();
  await tab.env.run(() => tab.mods.store.gitDiscard(tab.store, tab.repo(), { path: 'src', dir: true }));
  assert.equal(apiCalls(tab, 'discardProjectGitFiles').length, 0);
  assert.equal(questions[0].title, 'Discard the changes in 2 files in “src”?');

  tab.win.gitChangesConfirm = async () => true;
  await tab.env.run(() => tab.mods.store.gitDiscard(tab.store, tab.repo(), { path: 'src', dir: true }));
  assert.deepEqual(apiCalls(tab, 'discardProjectGitFiles'), [['discardProjectGitFiles', tab.project.id, '/repo', ['src/a.js', 'src/new.txt']]]);
  await tab.env.unmount();
});

test('Add to .gitignore runs at once; Remove from Git asks first', { skip }, async () => {
  const tab = await openTab({ changes: [porcelain('dist/a.js', ' M')] });
  let asked = 0;
  tab.win.gitChangesConfirm = async () => {
    asked += 1;
    return false;
  };
  tab.env.fake.take();
  await tab.env.run(() => tab.mods.store.gitIgnore(tab.store, tab.repo(), { path: 'dist', dir: true }, false));
  await tab.env.run(() => tab.mods.store.gitIgnore(tab.store, tab.repo(), { path: 'dist', dir: true }, true));
  assert.equal(asked, 1);
  assert.deepEqual(apiCalls(tab, 'ignoreProjectGitPaths'), [['ignoreProjectGitPaths', tab.project.id, '/repo', ['dist'], false]]);
  await tab.env.unmount();
});

/** A CodeMirror view as createUnifiedMergeViewer gives it, with a text that can be changed. */
function fakeEditorView(text) {
  const view = {
    text,
    destroyed: false,
    get state() {
      return { doc: { length: view.text.length, toString: () => view.text } };
    },
    destroy() {
      view.destroyed = true;
    },
    focus() {},
    requestMeasure() {},
  };
  return view;
}

/** A tab for the edit mode: the file on disk answers `readProjectGitEditFile`, saves answer from `saveResults`. */
async function editingTab(changes, { saveResults = [], results = {}, setup = null } = {}) {
  const views = [];
  const tab = await openTab({
    changes,
    results: {
      readProjectGitEditFile: () => Promise.resolve({ ok: true, content: 'a\nb\n', base: 'a\n', version: 'v1' }),
      saveProjectGitEditFile: () => Promise.resolve(saveResults.shift() || { ok: true, version: 'v2' }),
      ...results,
    },
    setup: (win, state, mods, project) => {
      win.createUnifiedMergeViewer = (host, base, content, { filename, ...options }) => {
        const view = fakeEditorView(content);
        views.push({ base, content, filename, options: plain(options), view });
        return view;
      };
      if (setup) setup(win, state, mods, project);
    },
  });
  tab.env.fake.take();
  return { tab, views };
}

test('the diff offers Edit for a file on disk, and Exit Edit Mode and Save while editing', { skip }, async () => {
  const changes = [porcelain('src/a.js', ' M'), porcelain('src/s.js', 'M '), porcelain('src/d.js', ' D')];
  const { tab } = await editingTab(changes);
  const head = async (side, path) => {
    await click(tab, rowByKey(tab.body, `${side}\0${path}`));
    return tab.body.querySelector('#git-diff-pane').innerHTML;
  };
  assert.match(await head('unstaged', 'src/a.js'), /git-edit-act/);
  assert.match(await head('staged', 'src/s.js'), /git-edit-act/);
  assert.doesNotMatch(await head('unstaged', 'src/d.js'), /git-edit-act/);
  // In edit mode: the head has Exit Edit Mode and Save.
  await click(tab, rowByKey(tab.body, 'unstaged\0src/a.js'));
  const host = tab.env.document.createElement('div');
  tab.state.editors.set('/repo\0src/a.js', { host, view: fakeEditorView('x'), version: 'v1', saved: 'x', busy: false, filePath: '/repo/src/a.js', kept: null, draftTimer: null });
  await tab.env.run(() => tab.store.emit());
  const editing = tab.body.querySelector('#git-diff-pane').innerHTML;
  assert.match(editing, /Exit Edit Mode/);
  assert.match(editing, /git-edit-save/);
  assert.match(editing, />Editing</);
  assert.doesNotMatch(editing, /git-file-act|git-edit-act/);
  await tab.env.unmount();

  // An older main process: no Edit.
  const older = await editingTab(changes, {
    setup: (win) =>
      onlyApi(win, {
        getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [repoOf(changes)] }),
        getProjectGitDiff: () => Promise.resolve({ ok: true, diff: '+x' }),
        stageProjectGitFiles: async () => ({ ok: true }),
      }),
  });
  await click(older.tab, rowByKey(older.tab.body, 'unstaged\0src/a.js'));
  assert.doesNotMatch(older.tab.body.querySelector('#git-diff-pane').innerHTML, /git-edit-act/);
  await older.tab.env.unmount();
});

test('Edit opens the file on disk against its staged copy, with every line shown and no merge buttons', { skip }, async () => {
  const { tab, views } = await editingTab([porcelain('src/a.js', 'MM')]);
  const repo = tab.repo();
  const item = { side: 'staged', change: repo.changes[0] };
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  await tab.env.settle();
  assert.deepEqual(apiCalls(tab, 'readProjectGitEditFile'), [['readProjectGitEditFile', tab.project.id, '/repo', 'src/a.js']]);
  assert.equal(views.length, 1);
  assert.deepEqual([views[0].base, views[0].content, views[0].filename], ['a\n', 'a\nb\n', 'src/a.js']);
  assert.deepEqual(views[0].options, { readOnly: false, mergeControls: false, collapse: false });
  assert.ok(tab.state.editors.has('/repo\0src/a.js'));
  // Opened again from the other side: the same file, the same editor.
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, { side: 'unstaged', change: repo.changes[0] }));
  assert.equal(views.length, 1);
  await tab.env.unmount();
});

test('Save writes against the version read, stays in edit mode and reads the lists again', { skip }, async () => {
  const { tab, views } = await editingTab([porcelain('src/a.js', ' M')]);
  const repo = tab.repo();
  const item = { side: 'unstaged', change: repo.changes[0] };
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  const session = tab.state.editors.get('/repo\0src/a.js');
  tab.env.fake.take();
  // Nothing typed: nothing to save.
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, { session }));
  assert.equal(apiCalls(tab, 'saveProjectGitEditFile').length, 0);
  views[0].view.text = 'a\nb\nc\n';
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, { session }));
  assert.deepEqual(apiCalls(tab, 'saveProjectGitEditFile', 'getProjectGitInfo'), [
    ['saveProjectGitEditFile', tab.project.id, '/repo', 'src/a.js', 'a\nb\nc\n', 'v1'],
    ['getProjectGitInfo', tab.project.id],
  ]);
  assert.equal(session.version, 'v2');
  assert.equal(tab.mods.edit.gitEditDirty(session), false);
  assert.ok(tab.state.editors.has('/repo\0src/a.js'));
  await tab.env.unmount();
});

test('a file changed on disk is overwritten only after asking', { skip }, async () => {
  const changed = { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version: 'v9' };
  const { tab, views } = await editingTab([porcelain('a.txt', ' M')], { saveResults: [changed, changed] });
  const repo = tab.repo();
  const item = { side: 'unstaged', change: repo.changes[0] };
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  const session = tab.state.editors.get('/repo\0a.txt');
  views[0].view.text = 'mine\n';
  const questions = [];
  tab.win.gitChangesConfirm = async (q) => {
    questions.push(plain(q));
    return false;
  };
  const saves = [];
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, { session }));
  saves.push(...apiCalls(tab, 'saveProjectGitEditFile'));
  assert.equal(questions[0].title, '“a.txt” changed on disk');
  assert.equal(questions[0].confirm, 'Overwrite');
  assert.equal(saves.length, 1);

  tab.win.gitChangesConfirm = async () => true;
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, { session }));
  saves.push(...apiCalls(tab, 'saveProjectGitEditFile'));
  // The second save of this round goes without a version: it overwrites.
  assert.deepEqual(plain(saves.map((c) => c[5])), ['v1', 'v1', null]);
  await tab.env.unmount();
});

test('Exit Edit Mode drops the editor and what was not saved, and reads the diff again', { skip }, async () => {
  // The diff read again does not come back in this test: its entry is what is asserted gone.
  const { tab, views } = await editingTab([porcelain('a.txt', ' M')], { results: { getProjectGitDiff: () => new Promise(() => {}) } });
  const repo = tab.repo();
  const item = { side: 'unstaged', change: repo.changes[0] };
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  tab.state.diffs.set(model.gitDiffKey(repo, 'unstaged', 'a.txt'), { diff: 'old' });
  views[0].view.text = 'unsaved\n';
  const questions = [];
  tab.win.gitChangesConfirm = async (q) => {
    questions.push(q.confirm);
    return questions.length > 1;
  };
  tab.env.fake.take();
  await tab.env.run(() => tab.mods.edit.gitExitEdit(tab.store, repo, item));
  assert.equal(tab.state.editors.size, 1, 'Cancel stays in edit mode');
  await tab.env.run(() => tab.mods.edit.gitExitEdit(tab.store, repo, item));
  assert.deepEqual(questions, ['Discard', 'Discard']);
  assert.equal(views[0].view.destroyed, true);
  assert.equal(tab.state.editors.size, 0);
  assert.equal(tab.state.diffs.has(model.gitDiffKey(repo, 'unstaged', 'a.txt')), false);
  const calls = apiCalls(tab, 'saveProjectGitEditFile', 'getProjectGitInfo', 'getProjectGitDiff');
  assert.equal(calls.filter((c) => c[0] === 'saveProjectGitEditFile').length, 0);
  assert.deepEqual(
    calls.map((c) => c[0]),
    ['getProjectGitInfo', 'getProjectGitDiff'],
  );
  await tab.env.unmount();
});

// --- The Save button, used as a person does: Edit, type, Save ---

const conflicted = (p) => ({ ...porcelain(p, 'UU'), status: 'conflicted', staged: false });
const MERGE = 'a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> topic\n';

/** An editing tab whose editors can be typed into: `type(path, text)` changes the text and tells the page, as CodeMirror does. */
async function typingTab(changes, options = {}) {
  const editors = new Map();
  const { tab } = await editingTab(changes, {
    ...options,
    results: {
      readProjectGitEditFile: () => Promise.resolve({ ok: true, content: MERGE, base: MERGE, version: 'v1' }),
      ...options.results,
    },
    setup: (win, state, mods, project) => {
      win.createUnifiedMergeViewer = (host, base, content, { filename, ...opts }) => {
        const view = fakeEditorView(content);
        host.dataset.editorOf = filename;
        editors.set(filename, { view, opts });
        return view;
      };
      if (options.setup) options.setup(win, state, mods, project);
    },
  });
  const type = (path, text) =>
    tab.env.run(() => {
      const { view, opts } = editors.get(path);
      view.text = text;
      opts.onDocChange();
    });
  const save = (body = tab.body) => body.querySelector('.git-edit-save');
  const edit = async (path, side, body = tab.body) => {
    await click(tab, rowByKey(body, `${side}\0${path}`));
    await click(tab, body.querySelector('.git-edit-act'));
  };
  // The files in edit mode are the window's: one left dirty would be kept as a draft in the next test.
  const close = async () => {
    for (const session of [...tab.mods.edit.gitEditSessions]) tab.mods.edit.gitDropEditSession(session);
    await tab.env.unmount();
  };
  return { tab, type, save, edit, close };
}

test('Save turns on as a file in conflict is typed in, and writes it', { skip }, async () => {
  const { tab, type, save, edit, close } = await typingTab([conflicted('src/a.js')]);
  await edit('src/a.js', 'merge');
  assert.equal(save().disabled, true, 'nothing typed yet');
  await type('src/a.js', 'a\nboth\n');
  assert.equal(save().disabled, false);
  tab.env.fake.take();
  await click(tab, save());
  assert.deepEqual(apiCalls(tab, 'saveProjectGitEditFile'), [['saveProjectGitEditFile', tab.project.id, '/repo', 'src/a.js', 'a\nboth\n', 'v1']]);
  assert.equal(save().disabled, true, 'saved');
  assert.equal(save().textContent, 'Save');
  await close();
});

test('Save still follows the typing after the Changes are drawn in another element', { skip }, async () => {
  const { tab, type, save, edit, close } = await typingTab([conflicted('src/a.js')]);
  await edit('src/a.js', 'merge');
  // The History closes and opens its panel, or expands it: the element goes, the file stays in edit mode.
  const next = tab.env.document.createElement('div');
  tab.body.remove();
  tab.env.document.body.appendChild(next);
  await tab.env.run(() => tab.mods.view.renderProjectGitTab(tab.project, next, { repoPath: '/repo' }));
  await tab.env.settle();
  assert.ok(next.querySelector('[data-editor-of="src/a.js"]'), 'the same editor, in its new place');
  await type('src/a.js', 'a\nboth\n');
  assert.equal(save(next).disabled, false);
  tab.env.fake.take();
  await click(tab, save(next));
  assert.equal(apiCalls(tab, 'saveProjectGitEditFile').length, 1);
  assert.equal(save(next).disabled, true, 'saved');
  await close();
});

test('two files in edit mode: each shows its own editor and its own Save', { skip }, async () => {
  const { tab, type, save, edit, close } = await typingTab([conflicted('a.txt'), conflicted('b.txt')]);
  const shown = () => [...tab.body.querySelectorAll('[data-editor-of]')].map((el) => el.dataset.editorOf);
  await edit('a.txt', 'merge');
  await type('a.txt', 'a\n');
  await edit('b.txt', 'merge');
  assert.deepEqual(shown(), ['b.txt']);
  assert.equal(save().disabled, true, 'nothing typed in b.txt');
  await type('b.txt', 'b\n');
  assert.equal(save().disabled, false);
  tab.env.fake.take();
  await click(tab, save());
  assert.deepEqual(
    apiCalls(tab, 'saveProjectGitEditFile').map((c) => [c[3], c[4]]),
    [['b.txt', 'b\n']],
  );
  // Back to the first: its text is still to save.
  await click(tab, rowByKey(tab.body, 'merge\0a.txt'));
  assert.deepEqual(shown(), ['a.txt']);
  assert.equal(save().disabled, false);
  await close();
});

// --- A diff's code in the editors' colours ---

const DIFF = ['diff --git a/x.js b/x.js', '--- a/x.js', '+++ b/x.js', '@@ -1,3 +1,3 @@', ' const a = 1;', '-const b = 2;', '+const b = 3;', '\\ No newline at end of file', '@@ -10,2 +10,2 @@ function f() {', '-old', '+new'].join('\n');

test("a diff with a file name has its code coloured by the editors: each hunk's old and new sides as wholes, the lines keeping their kind", () => {
  const ctx = loadContext();
  const calls = [];
  ctx.window.cmHighlightLines = (code, filename) => {
    calls.push([code, filename]);
    return code.split('\n').map((l) => `[${l}]`);
  };
  const html = ctx.gitDiffLines(DIFF, { filename: 'src/x.js' });
  assert.deepEqual(calls, [
    ['const a = 1;\nconst b = 2;', 'src/x.js'],
    ['const a = 1;\nconst b = 3;', 'src/x.js'],
    ['old', 'src/x.js'],
    ['new', 'src/x.js'],
  ]);
  const lines = html.match(/<span class="git-diff-line[^"]*">.*?<\/span>(?=<span class="git-diff-line|$)/g);
  assert.equal(lines.length, 11);
  assert.equal(lines[0], '<span class="git-diff-line header">diff --git a/x.js b/x.js</span>');
  assert.equal(lines[3], '<span class="git-diff-line hunk">@@ -1,3 +1,3 @@</span>');
  assert.equal(lines[4], '<span class="git-diff-line code"><span class="git-diff-sign"> </span>[const a = 1;]</span>');
  assert.equal(lines[5], '<span class="git-diff-line code remove"><span class="git-diff-sign">-</span>[const b = 2;]</span>');
  assert.equal(lines[6], '<span class="git-diff-line code add"><span class="git-diff-sign">+</span>[const b = 3;]</span>');
  assert.equal(lines[7], '<span class="git-diff-line">\\ No newline at end of file</span>');
  assert.equal(lines[10], '<span class="git-diff-line code add"><span class="git-diff-sign">+</span>[new]</span>');
});

test('a diff stays green and red as text without a file name, a highlighter, or a language the editors know', () => {
  const ctx = loadContext();
  const plain = ctx.gitDiffLines(DIFF);
  assert.match(plain, /<span class="git-diff-line add">\+const b = 3;<\/span>/);
  assert.equal(ctx.gitDiffLines(DIFF, { filename: 'x.js' }), plain);
  ctx.window.cmHighlightLines = () => null;
  assert.equal(ctx.gitDiffLines(DIFF, { filename: 'notes.unknown' }), plain);
});

test('unsaved text in edit mode is kept as a draft, comes back, and goes with a save', { skip }, async () => {
  const drafts = new Map();
  const { tab, views } = await editingTab([porcelain('src/a.js', ' M')], {
    results: {
      getDraft: (filePath) => drafts.get(filePath) || null,
      setDraft: (filePath, draft) => {
        drafts.set(filePath, draft);
        return { ok: true };
      },
      removeDraft: (filePath) => drafts.delete(filePath),
    },
    setup: (win) => {
      win.shareViewerDraft = () => {};
      win.cmSetText = (view, text) => {
        view.text = text;
      };
    },
  });
  const repo = tab.repo();
  const item = { side: 'unstaged', change: repo.changes[0] };
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  views[0].view.text = 'typed\n';
  let held = false;
  await tab.env.run((win) => {
    const event = new win.Event('beforeunload', { cancelable: true });
    win.dispatchEvent(event);
    held = event.defaultPrevented;
  });
  assert.equal(held, false);
  assert.deepEqual(plain(drafts.get('/repo/src/a.js')), { content: 'typed\n', base: 'a\nb\n' });

  // As after a restart: another window's edit mode starts from the draft.
  tab.state.editors.clear();
  await tab.env.run(() => tab.mods.edit.gitStartEdit(tab.store, repo, item));
  const session = tab.state.editors.get('/repo\0src/a.js');
  assert.equal(views.at(-1).view.text, 'typed\n');
  assert.equal(tab.mods.edit.gitEditDirty(session), true);
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, { session }));
  assert.equal(drafts.size, 0);
  await tab.env.unmount();
});

test('Staged Changes offers Commit before Unstage All, and opens the commit dialog for the repository', { skip }, async () => {
  const opened = [];
  const tab = await openTab({
    changes: [porcelain('a.js', 'M '), porcelain('b.js', ' M'), change('c.js', { indexStatus: 'U', worktreeStatus: 'U', status: 'conflicted' })],
    setup: (win) => {
      win.openCommitDialog = (params) => opened.push(params);
    },
  });
  const group = (label) => [...tab.body.querySelectorAll('.git-file-group')].find((el) => el.querySelector('.git-file-group-label').textContent === label);
  const staged = group('Staged Changes');
  assert.ok(staged.innerHTML.indexOf('data-act="commit"') >= 0);
  assert.ok(staged.innerHTML.indexOf('data-act="commit"') < staged.innerHTML.indexOf('data-act="unstage-all"'));
  assert.doesNotMatch(group('Changes').innerHTML, /data-act="commit"/);
  assert.doesNotMatch(group('Merge Changes').innerHTML, /data-act="commit"/);

  await click(tab, staged.querySelector('[data-act="commit"]'));
  assert.deepEqual(plain(opened), [{ projectId: tab.project.id, repoPath: '/repo' }]);
  await tab.env.unmount();
});
