// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What project-git-graph-view-layout.test.js and project-git-graph-view-layout-handlers.test.js share.

const srcPaths = require('../../testing/paths');
Object.assign(global, require('../../testing/git-graph/markup.tsx'));

// The tab is the TypeScript modules of src/renderer/views/git-graph (R12a):
// index.ts gathers what project-git-graph-view.js exported.
const GG_VIEW = srcPaths.file('src/renderer/views/git-graph/index.ts');

const view = require(GG_VIEW);

function fakeTargetElement(attrs, href) {
  const dataset = { ...attrs };
  const el = {
    dataset,
    getAttribute(name) {
      return name === 'href' ? href || null : null;
    },
    href,
    closest(selector) {
      return selector === '[data-gg-kind]' && dataset.ggKind ? el : null;
    },
  };
  return el;
}

module.exports = { view, fakeTargetElement };
