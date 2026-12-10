// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab (legacy project-worktrees-view.js): the tab's functions, dialogs and actions and the repository
// tabs' helpers (git-repo-tabs.js) are imported by their callers; installing it starts the focus refresh. (The names
// the golden page drives the tab by are testing/page-names/views/worktrees/island.ts.)
import { installWorktreesFocusRefresh } from './worktrees-tab';

/** git-repo-tabs.js's globals (gitRepoTabsHtml, gitRepoColors...): nothing calls them by name any more. */
export function installRepoTabs(): void {
  // Kept for islands/index.tsx, which calls it.
}

/** project-worktrees-view.js's globals. */
export function installWorktreesTab(): void {
  installWorktreesFocusRefresh();
}
