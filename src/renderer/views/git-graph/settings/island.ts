// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings (legacy git-graph-settings.js) used to be published
// under the names the classic scripts called them by, with the constants it
// declared. Nothing reads them off the page any more (the view and the tests
// import settings.ts), so both lists are empty: R23f.

/** The top-level functions of git-graph-settings.js still called by name: none. */
export const GIT_GRAPH_SETTINGS_GLOBALS: readonly string[] = [];

/** The constants of git-graph-settings.js still read by bare name: none. */
export const GIT_GRAPH_SETTINGS_VALUES: readonly string[] = [];

/** git-graph-settings.js's globals: none (kept for parts-island.ts). */
export function installGitGraphSettings(): void {
  // Nothing is published: see GIT_GRAPH_SETTINGS_GLOBALS.
}
