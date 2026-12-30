// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What git-graph-menus.test.js and git-graph-menus-refs.test.js share.

const srcPaths = require('../../testing/paths');

// menus.ts (once the browser-global script git-graph-menus.js) reads
// `window`, `PICONS` and the shared `showContextMenu` as page globals, so
// tests stub those on Node's `global` before requiring it, the same way
// other renderer-logic tests in this repo stub `document`/`window`. A failed
// action never goes through a native alert() — it calls ctx.onActionError,
// which the tests below capture on the ctx itself.
global.PICONS = {};
global.showContextMenu = (items, position) => {
  global.showContextMenu.calls.push({ items, position });
};
global.showContextMenu.calls = [];
global.window = { api: {} };

const menus = require(srcPaths.file('src/renderer/views/git-graph/menus/menus.ts'));
require(srcPaths.file('src/renderer/app/wire/git-graph.ts')).wireGitGraph();

// What the Git Graph asks of the page goes through page-deps.ts: the stubs a test puts on `global` are heard.
// This page has no knowledge links: its menus get no items from them.
const { bindPageDeps, pageLacking } = require('../../testing/page-deps');
bindPageDeps(
  require(srcPaths.file('src/renderer/views/git-graph/page-deps.ts')).pageDeps,
  pageLacking(() => globalThis, { knGitMenuItems: () => [] }),
);

function resetWindowApi(overrides = {}) {
  global.showContextMenu.calls = [];
  global.window.api = {
    runGitGraphAction: async () => ({ ok: true }),
    writeClipboard: (text) => {
      global.window.api.writeClipboard.calls.push(text);
    },
    openExternal: (url) => {
      global.window.api.openExternal.calls.push(url);
    },
    ...overrides,
  };
  global.window.api.writeClipboard.calls = [];
  global.window.api.openExternal.calls = [];
}

function labels(items) {
  return items.filter((i) => !i.sep).map((i) => i.label);
}

module.exports = { menus, resetWindowApi, labels };
