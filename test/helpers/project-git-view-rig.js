// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab loaded in a vm, for test/project-git-view*.test.js.
const srcPaths = require('../../testing/paths');
const vm = require('node:vm');
const golden = require('../../testing/golden');
const { installGitWorkspace } = require('../../testing/git-workspace-vm');
const { bindPageDeps } = require('../../testing/page-deps');

const skip = golden.missingDeps() || false;
const NOW = Date.UTC(2026, 0, 1, 15, 30);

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

// --- The tab, rendered in jsdom ---

const repoOf = (changes, extra = {}) => ({
  path: '/repo',
  git: true,
  branch: 'main',
  upstream: 'origin/main',
  ahead: 0,
  behind: 0,
  head: 'abc1234',
  detached: false,
  operation: null,
  commits: [],
  stats: { insertions: 0, deletions: 0 },
  changes,
  ...extra,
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
      getDraft: () => null,
      setDraft: () => ({ ok: true }),
      removeDraft: () => undefined,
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
  require(srcPaths.file('src/renderer/app/wire/git-changes.ts')).wireGitChanges();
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
const rowByKey = (body, key) => rowsOf(body).find((el) => el.dataset.key === key);

async function click(tab, element) {
  await tab.env.run((win) => {
    element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
  });
  await tab.env.settle();
}

const apiCalls = (tab, ...methods) =>
  tab.env.fake
    .take()
    .filter((call) => methods.includes(call.method))
    .map((call) => [call.method, ...call.args]);

module.exports = { skip, loadContext, change, plain, porcelain, repoOf, openTab, onlyApi, rowsOf, rowByKey, click, apiCalls };
