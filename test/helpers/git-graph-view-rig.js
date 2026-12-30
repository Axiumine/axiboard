// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab (views/git-graph) loaded for test/project-git-graph-view*.test.js, in the house `node --test`
// style used by test/git.test.js / test/projects.test.js: the modules are dedicated, side-effect-free-at-require-time
// files, so they are `require()`d directly (no jsdom/Electron) with the handful of browser globals they read
// (`escapeHtml`, `escapeAttr`, `PICONS`, `window.api`, `showContextMenu`, …) provided as plain stubs.
//
// Deliberately does NOT load git-graph-layout.js / git-graph-menus.js /
// git-graph-dialogs.js (files owned elsewhere): every call into them is
// behind a `typeof x === 'function'` guard, and this suite exists partly to
// prove that guard holds — the tab's own logic must not depend on those
// files being present. git-graph-settings.js is different: it's this same
// tab's own secondary-UI code, just split into its own file for size, so it
// loads here unguarded exactly like git-graph-render.js does.
const srcPaths = require('../../testing/paths');
const { installRepoTabs } = require('../../testing/repo-tabs-vm');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');
const GG_DIR = path.dirname(GG_VIEW) + path.sep;
const render = require(srcPaths.file('src/renderer/views/git-graph/render.ts'));

const settings = require(srcPaths.file('src/renderer/views/git-graph/settings/settings.ts'));

const compareModule = require(srcPaths.file('src/renderer/views/git-graph/compare/compare.ts'));

const view = require(GG_VIEW);
require(srcPaths.file('src/renderer/app/wire/git-graph.ts')).wireGitGraph();

// escapeHtml/escapeAttr run as the *actual* public/utils.js functions, not a
// reimplementation — a security test here must fail the moment the real
// escaping logic regresses, the same way a change to it would break the
// running app. escapeHtml's only environment dependency is
// `document.createElement('div')` (set .textContent, read .innerHTML back);
// this stand-in implements just that one DOM text-serialization rule
// (browsers escape &/</> in a text node, never quotes — quotes don't need it
// outside an attribute) so utils.js's own escapeHtml runs completely unmodified.
function fakeEscapingDiv() {
  let text = '';
  return {
    set textContent(value) {
      text = String(value);
    },
    get textContent() {
      return text;
    },
    get innerHTML() {
      return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
  };
}
const utilsContext = vm.createContext({ document: { createElement: () => fakeEscapingDiv() }, SessionConfig: {} });
vm.runInContext(fs.readFileSync(srcPaths.file('public/utils.js'), 'utf8'), utilsContext);
global.escapeHtml = utilsContext.escapeHtml;
global.escapeAttr = utilsContext.escapeAttr;

// buildGitChangeTree/gitTreeRows come from #98's public/project-git-view.js;
// a trimmed stand-in is enough here since that file's own tests cover the
// tree builder itself, and this suite only needs a tree shape to flow through.
global.buildGitChangeTree = (changes) => {
  const root = new Map();
  for (const change of changes) {
    const parts = String(change.path || '')
      .split('/')
      .filter(Boolean);
    let level = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      let node = level.get(part);
      if (!node || node.kind !== 'folder') {
        node = { kind: 'folder', name: part, children: new Map() };
        level.set(part, node);
      }
      level = node.children;
    }
    const fileName = parts[parts.length - 1] || change.path;
    level.set(`\0${fileName}`, { kind: 'file', name: fileName, change });
  }
  const toArray = (map) => [...map.values()].map((node) => (node.kind === 'folder' ? { ...node, children: toArray(node.children) } : node));
  return toArray(root);
};

global.gitTreeRows = (tree, collapsedSet, keyPrefix, depth = 0) => {
  const rows = [];
  for (const node of tree) {
    const key = keyPrefix ? `${keyPrefix}/${node.name}` : node.name;
    if (node.kind === 'folder') {
      const collapsed = collapsedSet.has(key);
      let count = 0;
      const countFiles = (n) => {
        for (const c of n) count += c.kind === 'file' ? 1 : countFiles(c.children);
      };
      countFiles(node.children);
      rows.push({ kind: 'folder', depth, name: node.name, key, count, collapsed });
      if (!collapsed) rows.push(...global.gitTreeRows(node.children, collapsedSet, key, depth + 1));
    } else {
      rows.push({ kind: 'file', depth, name: node.name, key, change: node.change });
    }
  }
  return rows;
};

// The History of several repositories: the shared selection and color modules,
// and the tabs' own helpers (repo-tabs.ts, installed as globals as in the window).
global.RepoSelection = require(srcPaths.file('public/repo-selection'));
global.RepoColors = require(srcPaths.file('public/repo-colors'));
global.pathBasename = (p) =>
  String(p || '')
    .split('/')
    .filter(Boolean)
    .pop() || '';
installRepoTabs(globalThis);

/** Drop the tab's modules from require's cache, for a fresh copy of their module-level state (once the single legacy file). */
function dropGitGraphModules() {
  for (const key of Object.keys(require.cache)) if (key.startsWith(GG_DIR)) delete require.cache[key];
  bindGitGraphDeps();
}
Object.assign(global, render);
Object.assign(global, settings);
Object.assign(global, compareModule);

// What the Git Graph asks of the page goes through page-deps.ts: the stubs a test puts on `global` are heard.
// This page has no layout module: without a computeGitGraphLayout stub the tab's fallback layout stands in.
function bindGitGraphDeps() {
  const pageDeps = require(srcPaths.file('src/renderer/views/git-graph/page-deps.ts')).pageDeps;
  const { bindPageDeps, pageLacking } = require('../../testing/page-deps');
  bindPageDeps(
    pageDeps,
    pageLacking(() => globalThis, { computeGitGraphLayout: render.gitGraphFallbackLayout }),
  );
}
bindGitGraphDeps();
Object.assign(global, view);

// --- Small fake-DOM element, enough for the paint/wire functions under test
// to run to completion without throwing — mirrors project-messages-view.test.js's
// hand-stubbed-element idea, generalised so every query returns *something*
// usable rather than enumerating every selector a render pass might touch. ---

function fakeElement() {
  return {
    style: {},
    dataset: {},
    className: '',
    innerHTML: '',
    textContent: '',
    isConnected: true,
    appendChild(child) {
      return child;
    },
    prepend() {},
    replaceChildren() {},
    remove() {},
    focus() {},
    select() {},
    scrollIntoView() {},
    closest() {
      return null;
    },
    getAttribute() {
      return null;
    },
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() {
        return false;
      },
    },
    querySelector() {
      return fakeElement();
    },
    querySelectorAll() {
      return [];
    },
  };
}

// === Load More must never jump the table back to the top ===

/** A body stub whose `.gg-table-wrap` survives an innerHTML replace with a
 * fresh (scrollTop: 0) node each time — the same thing a real DOM does —
 * so gitGraphPaint's own preserveScroll copy-forward is what's under test,
 * not an artifact of the stub remembering the old node. */
function fakeScrollBody() {
  let wrap = { scrollTop: 0, querySelectorAll: () => [], addEventListener() {} };
  return {
    isConnected: true,
    className: '',
    dataset: {},
    get innerHTML() {
      return this._html || '';
    },
    set innerHTML(v) {
      this._html = v;
      wrap = { scrollTop: 0, querySelectorAll: () => [], addEventListener() {} };
    },
    querySelector(sel) {
      if (sel === '.gg-table-wrap') return wrap;
      return fakeElement();
    },
    querySelectorAll: () => [],
  };
}

// === Inline Commit Details open under the clicked row and stay in view ===

function inlineDetailsState(id) {
  const state = view.gitGraphState(id);
  state.repositories = [{ path: '/repo', git: true }];
  state.selectedRepo = '/repo';
  state.rows = [
    { hash: 'c3', kind: 'commit', parents: ['c2'], subject: 'third' },
    { hash: 'c2', kind: 'commit', parents: ['c1'], subject: 'second' },
    { hash: 'c1', kind: 'commit', parents: [], subject: 'first' },
  ];
  state.layout = state.rows.map(() => ({ lane: 0, colorIndex: 0, edges: [] }));
  state.detailsLocation = 'inline';
  return state;
}

// === A History of several repositories ===
//
// More than one repository ticked in the tabs makes one merged table: a slice
// of data per repository, rows named "<tag>:<hash>", a Repository column. The
// tests below use made-up repositories, and `window.api` stubs keyed by the
// repository asked about.

const GG_API = '/code/api';
const GG_WEB = '/code/web';
const GG_DOCS = '/code/docs';
const ggNoRefs = () => ({ heads: [], remotes: [], tags: [] });

function ggCommit(hash, date, parents = [], extra = {}) {
  return { hash, shortHash: hash.slice(0, 7), parents, authorName: 'Ada', authorEmail: 'ada@example.com', authorDate: date, commitDate: date, subject: `Commit ${hash}`, refs: ggNoRefs(), ...extra };
}

/** A History state showing `paths` (the first is the primary). */
function ggMulti(id, paths = [GG_API, GG_WEB]) {
  const state = view.gitGraphState(id);
  state.repositories = [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p, git: true }));
  state.selectedRepo = paths[0];
  state.selectedRepos = [...paths];
  return { state, project: { id, folders: [GG_API, GG_WEB, GG_DOCS].map((p) => ({ path: p })) } };
}

/** The slices of the shown repositories, filled with `data` ({ path: fields }), and the merged rows computed. */
function ggFill(state, data) {
  view.gitGraphSyncSlices(state, view.gitGraphShownRepos(state));
  for (const [repoPath, fields] of Object.entries(data)) Object.assign(state.slices.get(repoPath), fields);
  view.gitGraphRecomputeLayout(state);
  return state;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function bodyWithMenu(menu) {
  const body = fakeElement();
  body.querySelector = (selector) => {
    if (selector === '#gg-branches-menu') return menu;
    const el = fakeElement();
    el.getBoundingClientRect = () => ({ bottom: 0, left: 0 });
    el.contains = () => false;
    return el;
  };
  return body;
}

function anchorStub() {
  return { getBoundingClientRect: () => ({ bottom: 10, left: 4 }), contains: () => false };
}

module.exports = {
  dropGitGraphModules,
  fakeElement,
  fakeScrollBody,
  inlineDetailsState,
  GG_API,
  GG_WEB,
  GG_DOCS,
  ggNoRefs,
  ggCommit,
  ggMulti,
  ggFill,
  flush,
  bodyWithMenu,
  anchorStub,
};
