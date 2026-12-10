// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph Compare (legacy git-graph-compare.js) is the module compare.ts, imported by its callers: nothing is
// left to do when the page loads. (gitGraphRenderCompareView and GG_COMPARE_MAX, which the tests still reach by name,
// are testing/page-names/views/git-graph/compare/island.ts.)

/** The entry of the page keeps the call where git-graph-compare.js was. */
export function installGitGraphCompare(): void {}
