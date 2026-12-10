// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository tabs primitive (the Git tab, the Git Graph, Worktrees, Pull
// Requests, Actions): built by the Worktrees port (R7, views/worktrees/RepoTabs.tsx
// and repo-tabs.ts, with the goldens of git-repo-tabs.js); RF2 publishes it
// here, with the other primitives, for the views that need it next. It moves
// here when git-repo-tabs.js is deleted.
export { RepoTabs } from '../views/worktrees/RepoTabs';
export type { RepoTabsProps } from '../views/worktrees/RepoTabs';
export { gitRepoColors, gitRepoSelectionOf, gitRepoTabLabel, gitSetRepoSelection, gitShownRepos } from '../views/worktrees/repo-tabs';
export type { RepoSelection, RepoTabRepo, RepoTabsOpts } from '../views/worktrees/repo-tabs';
