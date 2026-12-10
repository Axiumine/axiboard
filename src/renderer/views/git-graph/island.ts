// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab (legacy project-git-graph-view.js, git-graph-render.js and git-graph-layout.js) is the modules of
// this folder, imported by their callers: nothing is left to do when the page loads. (The few names that were still
// called by name, which the tests reach the same way, are testing/page-names/views/git-graph/island.ts.)

/** The entry of the page keeps the call where those scripts were. */
export function installGitGraph(): void {}
