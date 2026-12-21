// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/worktrees/island.ts (legacy project-worktrees-view.js): renderProjectWorktreesTab and
// wtTabState (the golden page drives the tab through them), and applyWorktreeSessionCounts, for the tests that drive a
// page by them (testing/page-names/README.md). git-repo-tabs.js's names were never published.
import { wtTabState } from '../../../../src/renderer/views/worktrees/worktrees-actions';
import { applyWorktreeSessionCounts, renderProjectWorktreesTab } from '../../../../src/renderer/views/worktrees/worktrees-tab';

export function installWorktreesTab(target: object = window): void {
  Object.assign(target, {
    renderProjectWorktreesTab,
    applyWorktreeSessionCounts,
    wtTabState: (projectId: string) => wtTabState(projectId),
  });
}
