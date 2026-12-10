// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab (was project-git-graph-view.js) as one module: every
// function the legacy script exported (module.exports) and published as a
// page global, from the modules it is split into. The tests require this;
// testing/page-names/views/git-graph/island.ts publishes them for the tests.
export * from './state';
export * from './helpers';
export * from './menu-ctx';
export * from './data';
export * from './paint';
export * from './control-bar';
export * from './table';
export * from './details';
export * from './file-view';
export * from './find';
export * from './keyboard';
export * from './watcher';
