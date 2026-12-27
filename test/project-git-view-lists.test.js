// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's Git Changes tab and the Git workspace shell, in TypeScript and React: the tree and
// list helpers (git-workspace/workspace.ts, git-changes/changes-model.ts), the tab's state and
// actions (changes-store.ts), its edit mode (edit-mode.ts) and the tab itself (GitChangesView.tsx),
// which these tests render in jsdom through the golden harness (testing/golden). The page's own
// globals (fileIconHtml, gitChangesConfirm, createUnifiedMergeViewer...) are stubs set on the window.
const srcPaths = require('../testing/paths');
// R23g: the editor, marked and DOMPurify are the names on the test's window: the registry the modules ask reads them there.
require('../testing/page-names/app/page-vendors-window.ts');
const { skip, loadContext, change, plain, porcelain, repoOf, openTab, onlyApi, rowsOf, rowByKey, click, apiCalls } = require('./helpers/project-git-view-rig');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const MODEL = srcPaths.file('src/renderer/views/git-changes/changes-model.ts');
const model = require(MODEL);
const DiffModel = require('../shared/src/git-diff-model.ts');

test('buildGitChangeTree nests by folder, sorting folders before files, natural + case-insensitive', () => {
  const ctx = loadContext();
  const changes = [change('src/b.js'), change('src/A.js'), change('readme.md'), change('src/file10.js'), change('src/file2.js'), change('assets/logo.png')];
  const tree = ctx.buildGitChangeTree(changes);

  assert.deepEqual(plain(tree.map((n) => [n.kind, n.name])), [
    ['folder', 'assets'],
    ['folder', 'src'],
    ['file', 'readme.md'],
  ]);

  const src = tree.find((n) => n.name === 'src');
  assert.deepEqual(plain(src.children.map((n) => n.name)), ['A.js', 'b.js', 'file2.js', 'file10.js']);
});

test('root-level files with no folder appear as plain file nodes', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([change('package.json'), change('README.md')]);
  assert.deepEqual(plain(tree.map((n) => n.kind)), ['file', 'file']);
  // Case-insensitive natural order: "package.json" vs "README.md" -> p < r.
  assert.deepEqual(plain(tree.map((n) => n.name)), ['package.json', 'README.md']);
});

test('compacts a folder chain of single children into one row, but not a folder with files or several subfolders', () => {
  const ctx = loadContext();
  const changes = [change('backend/docs/ai-engine/notes.md'), change('frontend/src/app.js'), change('frontend/test/app.test.js'), change('shared/util.js'), change('shared/lib/helpers.js')];
  const tree = ctx.buildGitChangeTree(changes);

  const backend = tree.find((n) => n.name.startsWith('backend'));
  assert.equal(backend.name, 'backend/docs/ai-engine');
  assert.equal(backend.children.length, 1);
  assert.equal(backend.children[0].kind, 'file');

  // frontend has two subfolders (src, test) -> not compacted.
  const frontend = tree.find((n) => n.name === 'frontend');
  assert.equal(frontend.name, 'frontend');
  assert.deepEqual(plain(frontend.children.map((c) => c.name)), ['src', 'test']);

  // shared has a file (util.js) alongside a subfolder (lib/) -> not compacted.
  const shared = tree.find((n) => n.name === 'shared');
  assert.equal(shared.name, 'shared');
  assert.deepEqual(plain(shared.children.map((c) => [c.kind, c.name])), [
    ['folder', 'lib'],
    ['file', 'util.js'],
  ]);
});

test('renamed files are placed at their new path (change.path), not the old one', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([change('new/location/file.js', { status: 'renamed', oldPath: 'old/spot/file.js' })]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, 'new/location');
  assert.equal(tree[0].children[0].change.path, 'new/location/file.js');
  assert.equal(tree[0].children[0].change.oldPath, 'old/spot/file.js');
});

test('gitTreeRows flattens with depth and group-seeded keys', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([change('a/b/one.js'), change('a/b/two.js'), change('a/c.js')]);
  const rows = ctx.gitTreeRows(tree, new Set(), 'modified');
  assert.deepEqual(plain(rows.map((r) => [r.kind, r.name, r.depth])), [
    ['folder', 'a', 0],
    ['folder', 'b', 1],
    ['file', 'one.js', 2],
    ['file', 'two.js', 2],
    ['file', 'c.js', 1],
  ]);
  const aRow = rows.find((r) => r.name === 'a');
  const bRow = rows.find((r) => r.name === 'b');
  assert.equal(aRow.key, 'modified/a');
  assert.equal(bRow.key, 'modified/a/b');
  // a's count must recurse through subfolder b (2 files) plus its own c.js.
  assert.equal(aRow.count, 3);
  assert.equal(bRow.count, 2);
});

test('a collapsed folder hides its descendants but keeps its own row', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([change('a/b/one.js'), change('a/b/two.js'), change('a/c.js')]);
  const allRows = ctx.gitTreeRows(tree, new Set(), 'modified');
  const bKey = allRows.find((r) => r.name === 'b').key;

  const collapsed = new Set([bKey]);
  const rows = ctx.gitTreeRows(tree, collapsed, 'modified');
  assert.deepEqual(plain(rows.map((r) => r.name)), ['a', 'b', 'c.js']);
  const bRow = rows.find((r) => r.name === 'b');
  assert.equal(bRow.collapsed, true);
  assert.equal(bRow.count, 2);
});

/** The stored mode as gitChangesViewMode / setGitChangesViewMode see it: `localStorage` is a global of the window. */
async function withStorage(impl, fn) {
  const tab = await openTab();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true, writable: true, enumerable: true });
  try {
    return await fn(tab.mods.store);
  } finally {
    Object.defineProperty(globalThis, 'localStorage', saved);
    await tab.env.unmount();
  }
}

test('gitChangesViewMode reads the stored mode and falls back to "tree" for missing, invalid, or throwing storage', { skip }, async () => {
  assert.equal(
    await withStorage(
      {
        getItem() {
          return null;
        },
        setItem() {},
      },
      (s) => s.gitChangesViewMode(),
    ),
    'tree',
  );
  assert.equal(
    await withStorage(
      {
        getItem() {
          return 'nonsense';
        },
        setItem() {},
      },
      (s) => s.gitChangesViewMode(),
    ),
    'tree',
  );
  assert.equal(
    await withStorage(
      {
        getItem() {
          throw new Error('blocked');
        },
        setItem() {},
      },
      (s) => s.gitChangesViewMode(),
    ),
    'tree',
  );
  assert.equal(
    await withStorage(
      {
        getItem() {
          return 'list';
        },
        setItem() {},
      },
      (s) => s.gitChangesViewMode(),
    ),
    'list',
  );
});

test('setGitChangesViewMode swallows a throwing localStorage', { skip }, async () => {
  await withStorage(
    {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error('blocked');
      },
    },
    async (s) => {
      assert.doesNotThrow(() => s.setGitChangesViewMode('tree'));
    },
  );
});

// --- The Changes list and diff: the tab's list/tree render and the folder-row click, not just the pure tree helpers above. ---

test('paintGitChanges renders a flat list in "list" mode and a folder tree in "tree" mode', { skip }, async () => {
  const changes = [porcelain('a/b/one.js', ' M'), porcelain('a/b/two.js', ' M'), porcelain('a/c.js', ' M'), porcelain('readme.md', ' M')];

  const listTab = await openTab({ changes, setup: (win) => win.localStorage.setItem('gitChangesView', 'list') });
  assert.equal(listTab.body.querySelector('.git-folder-row'), null);
  assert.equal(rowsOf(listTab.body).length, 4);
  await listTab.env.unmount();

  const treeTab = await openTab({ changes, setup: (win) => win.localStorage.setItem('gitChangesView', 'tree') });
  assert.notEqual(treeTab.body.querySelector('.git-folder-row'), null);
  await treeTab.env.unmount();
});

test('paintGitChanges only repaints the diff pane when repaintDiff is not false', { skip }, async () => {
  const tab = await openTab({ changes: [porcelain('a.js', ' M')] });
  const { prepareChanges } = tab.mods.store;
  // The diff read when the tab opened is forgotten: a repaint of the diff reads it again.
  tab.state.diffs.clear();
  tab.env.fake.take();
  await tab.env.run(() => prepareChanges(tab.store, tab.state, tab.repo(), false));
  assert.deepEqual(apiCalls(tab, 'getProjectGitDiff'), []);

  await tab.env.run(() => prepareChanges(tab.store, tab.state, tab.repo()));
  assert.equal(apiCalls(tab, 'getProjectGitDiff').length, 1);
  await tab.env.unmount();
});

test("a folder row's onclick toggles its collapsed state and repaints only the list, leaving the diff pane untouched", { skip }, async () => {
  const tab = await openTab({
    changes: [porcelain('a/b/one.js', ' M'), porcelain('a/b/two.js', ' M'), porcelain('a/c.js', ' M')],
    setup: (win) => win.localStorage.setItem('gitChangesView', 'tree'),
  });
  await click(tab, rowByKey(tab.body, 'unstaged\0a/c.js'));
  const diffPane = () => tab.body.querySelector('#git-diff-pane');
  const paintedDiff = diffPane().innerHTML;
  assert.notEqual(paintedDiff, '');

  // Folder 'a' (the outermost, first-rendered folder row) collapsed.
  const folderRowA = tab.body.querySelector('.git-folder-row');
  assert.ok(folderRowA);
  await click(tab, folderRowA);

  assert.equal(diffPane().innerHTML, paintedDiff);
  // The selected file (a/c.js) is now hidden, so its folder is highlighted instead.
  const list = tab.body.querySelector('#git-file-list');
  assert.deepEqual(
    [...list.children].map((c) => c.className),
    ['git-file-group', 'git-folder-row selected'],
  );
  // The row for the same folder has keyboard focus.
  const focused = tab.env.document.activeElement;
  assert.equal(focused, list.children[1]);
  assert.equal(focused.dataset.key, folderRowA.dataset.key);
  await tab.env.unmount();
});

test('tree rows show the tree node name (backslashes included) and keep the staged state visible', { skip }, async () => {
  const tab = await openTab({
    changes: [porcelain('docs/a\\b.md', 'M '), porcelain('docs/other.md', ' M')],
    setup: (win) => win.localStorage.setItem('gitChangesView', 'tree'),
  });
  const rows = rowsOf(tab.body);
  const backslash = rows.find((r) => r.querySelector('.git-file-path').textContent.includes('a\\b.md'));
  assert.ok(backslash, 'the full node name is shown, not what follows the backslash');
  assert.match(backslash.title, /\nStaged$/);
  assert.ok(rows.some((r) => /\nUnstaged$/.test(r.title)));
  await tab.env.unmount();
});

test('a collapsed folder that hides the selected file is highlighted in its place', { skip }, async () => {
  const tab = await openTab({
    changes: [porcelain('src/a.js', ' M'), porcelain('src/b.js', ' M'), porcelain('top.js', ' M')],
    setup: (win, state) => {
      win.localStorage.setItem('gitChangesView', 'tree');
      state.selectedFiles.set('/repo', 'unstaged\0src/b.js');
      state.collapsedFolders.set('/repo', new Set(['unstaged/src']));
    },
  });
  const folder = tab.body.querySelector('.git-folder-row');
  assert.equal(folder.className, 'git-folder-row selected');
  await tab.env.unmount();
});

test("the Git tab switches between History, Worktrees and the views of GitHub and of GitLab; Changes are History's", () => {
  const ctx = loadContext();
  assert.equal(ctx.projectGitView('p1'), 'history', 'a project opens on History');
  ctx.setProjectGitView('p1', 'worktrees');
  assert.equal(ctx.projectGitView('p1'), 'worktrees');
  ctx.setProjectGitView('p1', 'nonsense');
  assert.equal(ctx.projectGitView('p1'), 'worktrees', 'an unknown view is ignored');
  ctx.setProjectGitView('p1', 'changes');
  assert.equal(ctx.projectGitView('p1'), 'worktrees', 'Changes is no view of its own any more');
  ctx.gitTabState('p1').workspaceView = 'changes';
  assert.equal(ctx.projectGitView('p1'), 'history', 'a Changes left from before opens History');
  for (const view of ['pulls', 'issues', 'actions', 'gitlab-mrs', 'gitlab-issues', 'gitlab-pipelines', 'history']) {
    ctx.setProjectGitView('p1', view);
    assert.equal(ctx.projectGitView('p1'), view);
  }
});

test('the chosen repository goes along from History to Pull Requests, Actions and back', () => {
  const states = { history: { selectedRepo: '/code/api' }, pulls: { selectedRepo: null }, actions: { selectedRepo: null } };
  const ctx = loadContext();
  // The other views' states are globals of their own files.
  ctx.gitGraphState = () => states.history;
  ctx.prTabState = () => states.pulls;
  ctx.actTabState = () => states.actions;
  ctx.gitTabState('p2').workspaceView = 'history';
  ctx.setProjectGitView('p2', 'pulls');
  assert.equal(states.pulls.selectedRepo, '/code/api');
  states.pulls.selectedRepo = '/code/web';
  ctx.setProjectGitView('p2', 'actions');
  assert.equal(states.actions.selectedRepo, '/code/web');
  ctx.setProjectGitView('p2', 'history');
  assert.equal(states.history.selectedRepo, '/code/web');
  // Worktrees takes the repository too, and hands it on.
  ctx.wtTabState = () => states.worktrees;
  states.worktrees = { selectedRepo: null };
  ctx.setProjectGitView('p2', 'worktrees');
  assert.equal(states.worktrees.selectedRepo, '/code/web');
  states.worktrees.selectedRepo = '/code/api';
  ctx.setProjectGitView('p2', 'history');
  assert.equal(states.history.selectedRepo, '/code/api');
});

test('several repositories shown go along between History, Pull Requests and Worktrees', () => {
  const states = {
    history: { selectedRepo: '/code/api', selectedRepos: ['/code/api', '/code/web'] },
    pulls: { selectedRepo: null },
    worktrees: { selectedRepo: null },
    actions: { selectedRepo: null },
  };
  const ctx = loadContext();
  ctx.RepoSelection = require(srcPaths.file('public/repo-selection'));
  ctx.gitGraphState = () => states.history;
  ctx.prTabState = () => states.pulls;
  ctx.wtTabState = () => states.worktrees;
  ctx.actTabState = () => states.actions;
  ctx.gitTabState('p3').workspaceView = 'history';
  ctx.setProjectGitView('p3', 'pulls');
  assert.deepEqual([...states.pulls.selectedRepos], ['/code/api', '/code/web']);
  assert.equal(states.pulls.selectedRepo, '/code/api');
  ctx.setProjectGitView('p3', 'worktrees');
  assert.deepEqual([...states.worktrees.selectedRepos], ['/code/api', '/code/web']);
  // Actions shows one repository: the primary.
  ctx.setProjectGitView('p3', 'actions');
  assert.equal(states.actions.selectedRepo, '/code/api');
  // Back from Actions with a repository History shows: History keeps both.
  states.actions.selectedRepo = '/code/web';
  ctx.setProjectGitView('p3', 'history');
  assert.equal(states.history.selectedRepo, '/code/web');
  assert.deepEqual([...states.history.selectedRepos], ['/code/api', '/code/web']);
  // One History does not show: that one alone.
  ctx.setProjectGitView('p3', 'actions');
  states.actions.selectedRepo = '/code/docs';
  ctx.setProjectGitView('p3', 'pulls');
  assert.equal(states.pulls.selectedRepo, '/code/docs');
  assert.deepEqual([...states.pulls.selectedRepos], ['/code/docs']);
});

// --- Staging: lists by side, stage / unstage buttons ---

test('gitSideLists groups like VS Code: merge, staged, and changes (a file can be in both)', () => {
  const lists = plain(
    model.gitSideLists([
      change('both.js', { indexStatus: 'M', worktreeStatus: 'M' }),
      change('staged.js', { indexStatus: 'A', worktreeStatus: ' ', status: 'added' }),
      change('new.txt', { indexStatus: '?', worktreeStatus: '?', status: 'untracked' }),
      change('clash.js', { indexStatus: 'U', worktreeStatus: 'U', status: 'conflicted' }),
    ]),
  );
  assert.deepEqual(
    lists.merge.map((c) => c.path),
    ['clash.js'],
  );
  assert.deepEqual(
    lists.staged.map((c) => c.path),
    ['both.js', 'staged.js'],
  );
  assert.deepEqual(
    lists.unstaged.map((c) => c.path),
    ['both.js', 'new.txt'],
  );
  assert.equal(model.gitSideCode(change('n', { status: 'untracked', indexStatus: '?', worktreeStatus: '?' }), 'unstaged'), 'U');
  assert.equal(model.gitSideCode(change('d', { indexStatus: 'D', worktreeStatus: ' ' }), 'staged'), 'D');
});

test('with staging, the list has a heading per side and a stage or unstage button per file', { skip }, async () => {
  const tab = await openTab({
    changes: [change('src/both.js', { indexStatus: 'M', worktreeStatus: 'M' }), change('new.txt', { indexStatus: '?', worktreeStatus: '?', status: 'untracked' })],
    setup: (win) => {
      win.localStorage.setItem('gitChangesView', 'list');
      win.fileIconHtml = (name) => `<img data-icon="${name}">`;
    },
  });
  const groups = [...tab.body.querySelectorAll('.git-file-group')];
  assert.deepEqual(
    groups.map((g) => g.querySelector('.git-file-group-label').textContent),
    ['Staged Changes', 'Changes'],
  );
  const rows = rowsOf(tab.body);
  assert.deepEqual(
    rows.map((r) => r.dataset.key),
    ['staged\u0000src/both.js', 'unstaged\u0000src/both.js', 'unstaged\u0000new.txt'],
  );
  assert.match(rows[0].innerHTML, /data-act="unstage"/);
  assert.match(rows[2].innerHTML, /data-act="stage"/);
  assert.match(rows[2].innerHTML, /git-file-code untracked">U</);
  assert.match(rows[2].innerHTML, /data-icon="new.txt"/);
  // The first row is selected when nothing was.
  assert.equal(tab.state.selectedFiles.get('/repo'), 'staged\u0000src/both.js');

  // The stage button stages that file.
  tab.env.fake.take();
  await click(tab, rows[2].querySelector('[data-act="stage"]'));
  assert.deepEqual(apiCalls(tab, 'stageProjectGitFiles')[0], ['stageProjectGitFiles', tab.project.id, '/repo', ['new.txt'], true]);
  await tab.env.unmount();
});

test('after a file leaves its list the selection lands on the file now at that place', () => {
  const state = model.newTabState();
  const repo = { path: '/repo' };
  state.selectedFiles.set('/repo', 'unstaged\u0000a.js');
  state.selectionHint.set('/repo', { side: 'unstaged', path: 'a.js', index: 0 });
  const items = [
    { side: 'staged', change: change('a.js') },
    { side: 'unstaged', change: change('b.js') },
  ];
  assert.equal(model.gitSelectedItem(state, repo, items).change.path, 'b.js');
  state.selectionHint.set('/repo', { side: 'unstaged', path: 'a.js', index: 3 });
  assert.equal(model.gitSelectedItem(state, repo, items.slice(0, 1)).change.path, 'a.js', 'then the same file on the other side');
});

test('the hunks of a diff can be picked line by line, and a hunk staged as a whole', { skip }, async () => {
  const diff = ['diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,3 +1,3 @@ fn', ' a', '-b', '+B', ' c', ''].join('\n');
  const pane = async (code, side) => {
    const tab = await openTab({
      changes: [porcelain('f', code)],
      diff,
      diffId: 'd1',
      setup: (win, state) => state.picked.set(`/repo\u0000${side}\u0000f`, { diffId: 'd1', lines: new Set([6]) }),
    });
    const html = tab.body.querySelector('#git-diff-pane').innerHTML;
    await tab.env.unmount();
    return html;
  };
  const html = await pane(' M', 'unstaged');
  assert.match(html, /git-dl remove" data-index="5"/);
  assert.match(html, /git-dl add picked" data-index="6"/);
  assert.match(html, /Stage Hunk/);
  assert.match(await pane('M ', 'staged'), /Unstage Hunk/);
  assert.equal(model.gitDiffNote(DiffModel.parseUnifiedDiff('diff --git a/x b/x\nnew file mode 100644\n--- /dev/null\n+++ b/x\n')), 'New file');
});

test('Changes header: repository tabs first, the chosen path under them, no title above', { skip }, async () => {
  const tab = await openTab({
    repos: [repoOf([], { path: '/work/app' }), repoOf([], { path: '/work/api' })],
    setup: (win, state) => {
      state.selectedRepo = '/work/api';
    },
  });
  const html = tab.body.innerHTML;
  assert.doesNotMatch(html, /git-tab-title/);
  const picker = html.indexOf('git-repo-picker');
  const line = html.indexOf('git-tab-pathline');
  assert.ok(picker >= 0 && line > picker, 'the path comes after the tabs');
  assert.match(html, /<span class="git-tab-path mono">\/work\/api<\/span><\/div>/);
  assert.match(html, /git-repo-option active" data-index="1"[^>]*>api</);
  assert.doesNotMatch(html, /Read only/);
  await tab.env.unmount();
});

test('Changes header with one repository: only its path, with Read only when nothing can be staged', { skip }, async () => {
  const tab = await openTab({
    repos: [repoOf([], { path: '/work/app' })],
    setup: (win) => onlyApi(win, { getProjectGitInfo: () => Promise.resolve({ ok: true, repositories: [repoOf([], { path: '/work/app' })] }), getProjectGitDiff: () => Promise.resolve({ ok: true, diff: '' }) }),
  });
  const html = tab.body.innerHTML;
  assert.doesNotMatch(html, /git-repo-picker/);
  assert.match(html, /git-tab-pathline"><span class="git-tab-path mono">\/work\/app<\/span><span class="git-readonly">Read only<\/span>/);
  await tab.env.unmount();
});

test('paintGitRepository puts the summary (and any warning) after the path line', { skip }, async () => {
  const tab = await openTab({
    repos: [repoOf([], { path: '/work/app', branch: 'main' }), repoOf([], { path: '/work/api', branch: 'dev' })],
    setup: (win, state) => {
      state.selectedRepo = '/work/api';
    },
  });
  const html = tab.body.innerHTML;
  assert.doesNotMatch(html, /git-tab-title/);
  const order = ['git-repo-picker', 'git-tab-pathline', 'git-summary'].map((cls) => html.indexOf(cls));
  assert.ok(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], JSON.stringify(order));
  await tab.env.unmount();
});
