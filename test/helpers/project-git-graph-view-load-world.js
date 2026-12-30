// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What project-git-graph-view-load.test.js and project-git-graph-view-load-compare.test.js share.

const srcPaths = require('../../testing/paths');
Object.assign(global, require('../../testing/git-graph/markup.tsx'));

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');

const compareModule = require(srcPaths.file('src/renderer/views/git-graph/compare/compare.ts'));

const view = require(GG_VIEW);
require(srcPaths.file('src/renderer/app/wire/git-graph.ts')).wireGitGraph();

// What these tests ran with when they shared one file: no project on screen, so no load paints by itself.
global.selectedProject = () => null;

/** Records the comparisons opened over the History instead of drawing them. */
function capturePopups() {
  const popups = [];
  global.gitGraphShowComparePopup = (spec) => popups.push(spec);
  return {
    popups,
    restore: () => {
      global.gitGraphShowComparePopup = compareModule.gitGraphShowComparePopup;
    },
  };
}

module.exports = { compareModule, view, capturePopups };
