// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// R8: the Actions view of a project's Git tab (renderProjectActionsTab) and
// openActionsRun (a pull request's checks, a deployment's log open a run or a
// job in it), in React: the tab, the run and job pages, Management. Their
// callers import them (views/git-workspace/workspace.ts, pull-requests/page-deps.ts,
// views/actions/tab/mount.tsx), so nothing is published as a page global.
export function installActionsIsland(): void {
  // Kept for islands/index.tsx, which calls it.
}
