// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/git-graph/island.ts (the Git Graph tab's project-git-graph-view.js, git-graph-render.js and
// git-graph-layout.js names), for the tests that drive a page by them (testing/page-names/README.md).
import * as View from '../../../../src/renderer/views/git-graph/index';

/** The view's functions that were called by name:
 * gitGraphState, gitGraphSaveUiPrefs, gitGraphFocusPending, renderProjectGitGraphTab (views/project-files/files-tab.tsx), gitGraphRenderFileWindow
 * (the project window), gitGraphMarkStale, gitGraphRefreshAfterCommit (the golden scenarios). */
export const GIT_GRAPH_VIEW_GLOBALS = [
  'gitGraphState', 'gitGraphSaveUiPrefs', 'gitGraphFocusPending', 'renderProjectGitGraphTab', 'gitGraphRenderFileWindow',
  'gitGraphMarkStale', 'gitGraphRefreshAfterCommit',
] as const;

export function installGitGraph(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  const from = View as unknown as Record<string, unknown>;
  for (const name of GIT_GRAPH_VIEW_GLOBALS) {
    if (typeof from[name] !== 'function') throw new Error(`git-graph island: ${name} is not exported`);
    target[name] = from[name];
  }
}
