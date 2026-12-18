// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's Git Changes tab and the Git workspace shell, in TypeScript and React: the tree and
// list helpers (git-workspace/workspace.ts, git-changes/changes-model.ts), the tab's state and
// actions (changes-store.ts), its edit mode (edit-mode.ts) and the tab itself (GitChangesView.tsx),
// which these tests render in jsdom through the golden harness (testing/golden). The page's own
// globals (fileIconHtml, gitChangesConfirm, createUnifiedMergeViewer...) are stubs set on the window.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const golden = require('../testing/golden');
const { installGitWorkspace } = require('../testing/git-workspace-vm');
const { bindPageDeps } = require('../testing/page-deps');
// R23g: the editor, marked and DOMPurify are the names on the test's window: the registry the modules ask reads them there.
require('../testing/page-names/app/page-vendors-window.ts');

const skip = golden.missingDeps() || false;
const NOW = Date.UTC(2026, 0, 1, 15, 30);
const MODEL = srcPaths.file('src/renderer/views/git-changes/changes-model.ts');
const model = require(MODEL);
const DiffModel = require('../shared/src/git-diff-model.ts');

/** The workspace helpers (tree, tab views, diff lines) in a vm context, the way the other Git views get them. */
function loadContext() {
  const context = vm.createContext({ window: { api: {} } });
  installGitWorkspace(context);
  return context;
}

function change(p, extra) {
  return Object.assign({ path: p, status: 'modified' }, extra);
}

// Values built inside the vm context are objects of that realm (its own
// Array/Object), so deepStrictEqual against a plain literal here would fail
// on prototype identity alone. A JSON round-trip normalizes to this realm.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

const porcelain = (p, code) => ({ path: p, code, indexStatus: code[0], worktreeStatus: code[1], status: code === '??' ? 'untracked' : 'modified', staged: code[0] !== ' ' && code[0] !== '?' });
const labels = (items) => plain(items.map(item => (item.sep ? '—' : item.label)));

// --- The tab, rendered in jsdom ---

const repoOf = (changes, extra = {}) => ({
  path: '/repo', git: true, branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, head: 'abc1234', detached: false, operation: null,
  commits: [], stats: { insertions: 0, deletions: 0 }, changes, ...extra,
});

let projectSeq = 0;

/**
 * The Changes tab of a project, open on `repos` (or one repository with `changes`). `setup(win, state, mods)`
 * runs before it renders: the page's globals, the per-project state. Returns what the tests drive.
 */
async function openTab({ changes = [], repos = null, results = {}, setup = null, diff = '+x', diffId = null } = {}) {
  const React = require('react');
  const repositories = repos || [repoOf(changes)];
  const env = await golden.renderReact(React.createElement(React.Fragment), {
    results: {
      getProjectGitInfo: () => Promise.resolve({ ok: true, repositories }),
      getProjectGitDiff: () => Promise.resolve({ ok: true, diff, diffId }),
      // Sync answers, as the preload gives them.
      getDraft: () => null, setDraft: () => ({ ok: true }), removeDraft: () => undefined,
      ...results,
    },
    time: NOW,
  });
  // The modules load after the env: react-dom looks for a DOM once.
  const mods = {
    view: require(srcPaths.file('src/renderer/views/git-changes/GitChangesView.tsx')),
    store: require(srcPaths.file('src/renderer/views/git-changes/changes-store.ts')),
    edit: require(srcPaths.file('src/renderer/views/git-changes/edit-mode.ts')),
  };
  // The tab asks the page through page-deps.ts: the stubs a test puts on the window are heard.
  bindPageDeps(require(srcPaths.file('src/renderer/views/git-changes/page-deps.ts')).pageDeps, () => env.window);
  const project = { id: `p${++projectSeq}` };
  const win = env.window;
  win.selectedProject = () => project;
  win.projectTab = () => 'git';
  win.projectGitView = () => 'changes';
  const state = mods.store.tabState(project.id);
  if (setup) setup(win, state, mods, project);
  const body = env.document.createElement('div');
  env.document.body.appendChild(body);
  await env.run(() => mods.view.renderProjectGitTab(project, body));
  await env.settle();
  const store = mods.store.storeFor(project, body);
  return { env, win, mods, project, body, state, store, repo: () => mods.store.currentRepo(state) };
}

/** window.api as an older main process has it: only these members. */
function onlyApi(win, members) {
  Object.defineProperty(win, 'api', { value: members, configurable: true, writable: true, enumerable: true });
}

const rowsOf = (body) => [...body.querySelectorAll('.git-file-row')];
const rowByKey = (body, key) => rowsOf(body).find(el => el.dataset.key === key);

async function click(tab, element) {
  await tab.env.run((win) => { element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  await tab.env.settle();
}

const apiCalls = (tab, ...methods) => tab.env.fake.take().filter(call => methods.includes(call.method)).map(call => [call.method, ...call.args]);

test('buildGitChangeTree nests by folder, sorting folders before files, natural + case-insensitive', () => {
  const ctx = loadContext();
  const changes = [
    change('src/b.js'),
    change('src/A.js'),
    change('readme.md'),
    change('src/file10.js'),
    change('src/file2.js'),
    change('assets/logo.png'),
  ];
  const tree = ctx.buildGitChangeTree(changes);

  assert.deepEqual(plain(tree.map(n => [n.kind, n.name])), [
    ['folder', 'assets'],
    ['folder', 'src'],
    ['file', 'readme.md'],
  ]);

  const src = tree.find(n => n.name === 'src');
  assert.deepEqual(plain(src.children.map(n => n.name)), ['A.js', 'b.js', 'file2.js', 'file10.js']);
});

test('root-level files with no folder appear as plain file nodes', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([change('package.json'), change('README.md')]);
  assert.deepEqual(plain(tree.map(n => n.kind)), ['file', 'file']);
  // Case-insensitive natural order: "package.json" vs "README.md" -> p < r.
  assert.deepEqual(plain(tree.map(n => n.name)), ['package.json', 'README.md']);
});

test('compacts a folder chain of single children into one row, but not a folder with files or several subfolders', () => {
  const ctx = loadContext();
  const changes = [
    change('backend/docs/ai-engine/notes.md'),
    change('frontend/src/app.js'),
    change('frontend/test/app.test.js'),
    change('shared/util.js'),
    change('shared/lib/helpers.js'),
  ];
  const tree = ctx.buildGitChangeTree(changes);

  const backend = tree.find(n => n.name.startsWith('backend'));
  assert.equal(backend.name, 'backend/docs/ai-engine');
  assert.equal(backend.children.length, 1);
  assert.equal(backend.children[0].kind, 'file');

  // frontend has two subfolders (src, test) -> not compacted.
  const frontend = tree.find(n => n.name === 'frontend');
  assert.equal(frontend.name, 'frontend');
  assert.deepEqual(plain(frontend.children.map(c => c.name)), ['src', 'test']);

  // shared has a file (util.js) alongside a subfolder (lib/) -> not compacted.
  const shared = tree.find(n => n.name === 'shared');
  assert.equal(shared.name, 'shared');
  assert.deepEqual(plain(shared.children.map(c => [c.kind, c.name])), [['folder', 'lib'], ['file', 'util.js']]);
});

test('renamed files are placed at their new path (change.path), not the old one', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([
    change('new/location/file.js', { status: 'renamed', oldPath: 'old/spot/file.js' }),
  ]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].name, 'new/location');
  assert.equal(tree[0].children[0].change.path, 'new/location/file.js');
  assert.equal(tree[0].children[0].change.oldPath, 'old/spot/file.js');
});

test('gitTreeRows flattens with depth and group-seeded keys', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([
    change('a/b/one.js'),
    change('a/b/two.js'),
    change('a/c.js'),
  ]);
  const rows = ctx.gitTreeRows(tree, new Set(), 'modified');
  assert.deepEqual(plain(rows.map(r => [r.kind, r.name, r.depth])), [
    ['folder', 'a', 0],
    ['folder', 'b', 1],
    ['file', 'one.js', 2],
    ['file', 'two.js', 2],
    ['file', 'c.js', 1],
  ]);
  const aRow = rows.find(r => r.name === 'a');
  const bRow = rows.find(r => r.name === 'b');
  assert.equal(aRow.key, 'modified/a');
  assert.equal(bRow.key, 'modified/a/b');
  // a's count must recurse through subfolder b (2 files) plus its own c.js.
  assert.equal(aRow.count, 3);
  assert.equal(bRow.count, 2);
});

test('a collapsed folder hides its descendants but keeps its own row', () => {
  const ctx = loadContext();
  const tree = ctx.buildGitChangeTree([
    change('a/b/one.js'),
    change('a/b/two.js'),
    change('a/c.js'),
  ]);
  const allRows = ctx.gitTreeRows(tree, new Set(), 'modified');
  const bKey = allRows.find(r => r.name === 'b').key;

  const collapsed = new Set([bKey]);
  const rows = ctx.gitTreeRows(tree, collapsed, 'modified');
  assert.deepEqual(plain(rows.map(r => r.name)), ['a', 'b', 'c.js']);
  const bRow = rows.find(r => r.name === 'b');
  assert.equal(bRow.collapsed, true);
  assert.equal(bRow.count, 2);
});

/** The stored mode as gitChangesViewMode / setGitChangesViewMode see it: `localStorage` is a global of the window. */
async function withStorage(impl, fn) {
  const tab = await openTab();
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: impl, configurable: true, writable: true, enumerable: true });
  try { return await fn(tab.mods.store); } finally {
    Object.defineProperty(globalThis, 'localStorage', saved);
    await tab.env.unmount();
  }
}

test('gitChangesViewMode reads the stored mode and falls back to "tree" for missing, invalid, or throwing storage', { skip }, async () => {
  assert.equal(await withStorage({ getItem() { return null; }, setItem() {} }, s => s.gitChangesViewMode()), 'tree');
  assert.equal(await withStorage({ getItem() { return 'nonsense'; }, setItem() {} }, s => s.gitChangesViewMode()), 'tree');
  assert.equal(await withStorage({ getItem() { throw new Error('blocked'); }, setItem() {} }, s => s.gitChangesViewMode()), 'tree');
  assert.equal(await withStorage({ getItem() { return 'list'; }, setItem() {} }, s => s.gitChangesViewMode()), 'list');
});

test('setGitChangesViewMode swallows a throwing localStorage', { skip }, async () => {
  await withStorage({ getItem() { return null; }, setItem() { throw new Error('blocked'); } }, async (s) => {
    assert.doesNotThrow(() => s.setGitChangesViewMode('tree'));
  });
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
  assert.deepEqual([...list.children].map(c => c.className), ['git-file-group', 'git-folder-row selected']);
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
  const backslash = rows.find(r => r.querySelector('.git-file-path').textContent.includes('a\\b.md'));
  assert.ok(backslash, 'the full node name is shown, not what follows the backslash');
  assert.match(backslash.title, /\nStaged$/);
  assert.ok(rows.some(r => /\nUnstaged$/.test(r.title)));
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

test('the Git tab switches between History, Worktrees, Pull Requests, Issues and Actions, in that order; Changes are History\'s', () => {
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
  const html = ctx.gitWorkspaceNavHtml('worktrees');
  const labels = [...html.matchAll(/data-git-view="(\w+)"[^>]*>([^<]+)</g)].map(m => [m[1], m[2]]);
  assert.deepEqual(labels, [['history', 'History'], ['worktrees', 'Worktrees'], ['pulls', 'Pull Requests'], ['issues', 'Issues'], ['actions', 'Actions']]);
  assert.match(html, /id="git-workspace-worktrees-tab" class="git-workspace-nav-btn active"/);
  ctx.setProjectGitView('p1', 'pulls');
  assert.equal(ctx.projectGitView('p1'), 'pulls');
  ctx.setProjectGitView('p1', 'actions');
  assert.equal(ctx.projectGitView('p1'), 'actions');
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
    pulls: { selectedRepo: null }, worktrees: { selectedRepo: null }, actions: { selectedRepo: null },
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
  const lists = plain(model.gitSideLists([
    change('both.js', { indexStatus: 'M', worktreeStatus: 'M' }),
    change('staged.js', { indexStatus: 'A', worktreeStatus: ' ', status: 'added' }),
    change('new.txt', { indexStatus: '?', worktreeStatus: '?', status: 'untracked' }),
    change('clash.js', { indexStatus: 'U', worktreeStatus: 'U', status: 'conflicted' }),
  ]));
  assert.deepEqual(lists.merge.map(c => c.path), ['clash.js']);
  assert.deepEqual(lists.staged.map(c => c.path), ['both.js', 'staged.js']);
  assert.deepEqual(lists.unstaged.map(c => c.path), ['both.js', 'new.txt']);
  assert.equal(model.gitSideCode(change('n', { status: 'untracked', indexStatus: '?', worktreeStatus: '?' }), 'unstaged'), 'U');
  assert.equal(model.gitSideCode(change('d', { indexStatus: 'D', worktreeStatus: ' ' }), 'staged'), 'D');
});

test('with staging, the list has a heading per side and a stage or unstage button per file', { skip }, async () => {
  const tab = await openTab({
    changes: [
      change('src/both.js', { indexStatus: 'M', worktreeStatus: 'M' }),
      change('new.txt', { indexStatus: '?', worktreeStatus: '?', status: 'untracked' }),
    ],
    setup: (win) => {
      win.localStorage.setItem('gitChangesView', 'list');
      win.fileIconHtml = (name) => `<img data-icon="${name}">`;
    },
  });
  const groups = [...tab.body.querySelectorAll('.git-file-group')];
  assert.deepEqual(groups.map(g => g.querySelector('.git-file-group-label').textContent), ['Staged Changes', 'Changes']);
  const rows = rowsOf(tab.body);
  assert.deepEqual(rows.map(r => r.dataset.key), ['staged\u0000src/both.js', 'unstaged\u0000src/both.js', 'unstaged\u0000new.txt']);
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
      changes: [porcelain('f', code)], diff, diffId: 'd1',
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
    setup: (win, state) => { state.selectedRepo = '/work/api'; },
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
    repos: [
      repoOf([], { path: '/work/app', branch: 'main' }),
      repoOf([], { path: '/work/api', branch: 'dev' }),
    ],
    setup: (win, state) => { state.selectedRepo = '/work/api'; },
  });
  const html = tab.body.innerHTML;
  assert.doesNotMatch(html, /git-tab-title/);
  const order = ['git-repo-picker', 'git-tab-pathline', 'git-summary'].map(cls => html.indexOf(cls));
  assert.ok(order.every(i => i >= 0) && order[0] < order[1] && order[1] < order[2], JSON.stringify(order));
  await tab.env.unmount();
});


// --- Discard and .gitignore: row buttons, right-click menu, confirmation ---

const ICONS = { plus: '+', minus: '-', discard: 'x' };

test('the row menu offers Discard in Changes and the .gitignore entry that fits the file or folder', { skip }, async () => {
  const changes = [porcelain('src/a.js', ' M'), porcelain('src/new.txt', '??'), porcelain('b.js', 'M ')];
  const tab = await openTab({ changes });
  const { rowMenuItems } = tab.mods.store;
  const repo = tab.repo();
  const menu = (side, target) => labels(rowMenuItems(tab.store, repo, side, target, ICONS));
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
  assert.deepEqual(groups.map(el => html(el).includes('data-act="discard-all"')), [false, true]);
  const folders = [...tab.body.querySelectorAll('.git-folder-row')];
  assert.deepEqual(folders.map(el => [el.dataset.key, html(el).includes('data-act="discard"')]), [['staged/lib', false], ['unstaged/src', true]]);
  const files = rowsOf(tab.body);
  assert.deepEqual(files.map(el => html(el).includes('data-act="discard"')), [false, true]);
  await tab.env.unmount();
});

test('Discard asks first, then discards exactly the files it counted', { skip }, async () => {
  const changes = [porcelain('src/a.js', ' M'), porcelain('src/new.txt', '??'), porcelain('srcx/c.js', ' M')];
  const tab = await openTab({ changes });
  const questions = [];
  tab.win.gitChangesConfirm = async (question) => { questions.push(plain(question)); return false; };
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
  tab.win.gitChangesConfirm = async () => { asked += 1; return false; };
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
    get state() { return { doc: { length: view.text.length, toString: () => view.text } }; },
    destroy() { view.destroyed = true; },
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
      win.createUnifiedMergeViewer = (host, base, content, filename, options) => {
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
    setup: (win) => onlyApi(win, {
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
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, session));
  assert.equal(apiCalls(tab, 'saveProjectGitEditFile').length, 0);
  views[0].view.text = 'a\nb\nc\n';
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, session));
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
  tab.win.gitChangesConfirm = async (q) => { questions.push(plain(q)); return false; };
  const saves = [];
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, session));
  saves.push(...apiCalls(tab, 'saveProjectGitEditFile'));
  assert.equal(questions[0].title, '“a.txt” changed on disk');
  assert.equal(questions[0].confirm, 'Overwrite');
  assert.equal(saves.length, 1);

  tab.win.gitChangesConfirm = async () => true;
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, session));
  saves.push(...apiCalls(tab, 'saveProjectGitEditFile'));
  // The second save of this round goes without a version: it overwrites.
  assert.deepEqual(plain(saves.map(c => c[5])), ['v1', 'v1', null]);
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
  tab.win.gitChangesConfirm = async (q) => { questions.push(q.confirm); return questions.length > 1; };
  tab.env.fake.take();
  await tab.env.run(() => tab.mods.edit.gitExitEdit(tab.store, repo, item));
  assert.equal(tab.state.editors.size, 1, 'Cancel stays in edit mode');
  await tab.env.run(() => tab.mods.edit.gitExitEdit(tab.store, repo, item));
  assert.deepEqual(questions, ['Discard', 'Discard']);
  assert.equal(views[0].view.destroyed, true);
  assert.equal(tab.state.editors.size, 0);
  assert.equal(tab.state.diffs.has(model.gitDiffKey(repo, 'unstaged', 'a.txt')), false);
  const calls = apiCalls(tab, 'saveProjectGitEditFile', 'getProjectGitInfo', 'getProjectGitDiff');
  assert.equal(calls.filter(c => c[0] === 'saveProjectGitEditFile').length, 0);
  assert.deepEqual(calls.map(c => c[0]), ['getProjectGitInfo', 'getProjectGitDiff']);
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
      win.createUnifiedMergeViewer = (host, base, content, filename, opts) => {
        const view = fakeEditorView(content);
        host.dataset.editorOf = filename;
        editors.set(filename, { view, opts });
        return view;
      };
      if (options.setup) options.setup(win, state, mods, project);
    },
  });
  const type = (path, text) => tab.env.run(() => {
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
  const shown = () => [...tab.body.querySelectorAll('[data-editor-of]')].map(el => el.dataset.editorOf);
  await edit('a.txt', 'merge');
  await type('a.txt', 'a\n');
  await edit('b.txt', 'merge');
  assert.deepEqual(shown(), ['b.txt']);
  assert.equal(save().disabled, true, 'nothing typed in b.txt');
  await type('b.txt', 'b\n');
  assert.equal(save().disabled, false);
  tab.env.fake.take();
  await click(tab, save());
  assert.deepEqual(apiCalls(tab, 'saveProjectGitEditFile').map(c => [c[3], c[4]]), [['b.txt', 'b\n']]);
  // Back to the first: its text is still to save.
  await click(tab, rowByKey(tab.body, 'merge\0a.txt'));
  assert.deepEqual(shown(), ['a.txt']);
  assert.equal(save().disabled, false);
  await close();
});

// --- A diff's code in the editors' colours ---

const DIFF = [
  'diff --git a/x.js b/x.js',
  '--- a/x.js',
  '+++ b/x.js',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '\\ No newline at end of file',
  '@@ -10,2 +10,2 @@ function f() {',
  '-old',
  '+new',
].join('\n');

test('a diff with a file name has its code coloured by the editors: each hunk\'s old and new sides as wholes, the lines keeping their kind', () => {
  const ctx = loadContext();
  const calls = [];
  ctx.window.cmHighlightLines = (code, filename) => { calls.push([code, filename]); return code.split('\n').map(l => `[${l}]`); };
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
      getDraft: filePath => drafts.get(filePath) || null,
      setDraft: (filePath, draft) => { drafts.set(filePath, draft); return { ok: true }; },
      removeDraft: filePath => drafts.delete(filePath),
    },
    setup: (win) => {
      win.shareViewerDraft = () => {};
      win.cmSetText = (view, text) => { view.text = text; };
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
  await tab.env.run(() => tab.mods.edit.gitSaveEdit(tab.store, repo, item, session));
  assert.equal(drafts.size, 0);
  await tab.env.unmount();
});

test('Staged Changes offers Commit before Unstage All, and opens the commit dialog for the repository', { skip }, async () => {
  const opened = [];
  const tab = await openTab({
    changes: [porcelain('a.js', 'M '), porcelain('b.js', ' M'), change('c.js', { indexStatus: 'U', worktreeStatus: 'U', status: 'conflicted' })],
    setup: (win) => { win.openCommitDialog = (params) => opened.push(params); },
  });
  const group = (label) => [...tab.body.querySelectorAll('.git-file-group')].find(el => el.querySelector('.git-file-group-label').textContent === label);
  const staged = group('Staged Changes');
  assert.ok(staged.innerHTML.indexOf('data-act="commit"') >= 0);
  assert.ok(staged.innerHTML.indexOf('data-act="commit"') < staged.innerHTML.indexOf('data-act="unstage-all"'));
  assert.doesNotMatch(group('Changes').innerHTML, /data-act="commit"/);
  assert.doesNotMatch(group('Merge Changes').innerHTML, /data-act="commit"/);

  await click(tab, staged.querySelector('[data-act="commit"]'));
  assert.deepEqual(plain(opened), [{ projectId: tab.project.id, repoPath: '/repo' }]);
  await tab.env.unmount();
});
