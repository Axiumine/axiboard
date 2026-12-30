// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git views are given of the modules above them, which import them: the workspace, the Git Graph, the Changes
// and the pull requests.
import { actTabState } from '../../views/actions/tab/controller';
import { openActionsRun, renderProjectActionsTab } from '../../views/actions/tab/mount';
import { renderProjectGitGraphTab } from '../../views/git-graph/data';
import { gitGraphState } from '../../views/git-graph/state';
import { setGitViews, type GitViews } from '../../views/git-workspace/workspace';
import { setActionsRunOpener } from '../../views/pull-requests/page-deps';
import { renderProjectPullRequestsTab } from '../../views/pull-requests/tab';
import { prTabState } from '../../views/pull-requests/tab-model';
import { wtTabState } from '../../views/worktrees/worktrees-actions';
import { renderProjectWorktreesTab } from '../../views/worktrees/worktrees-tab';
import { wireGitChanges } from './git-changes';
import { wireGitGraph } from './git-graph';

/** The views of the workspace (a test with a workspace module of its own gives them to it). */
export const gitViews = (): GitViews => ({ gitGraphState, prTabState, wtTabState, actTabState, renderProjectWorktreesTab, renderProjectPullRequestsTab, renderProjectActionsTab, renderProjectGitGraphTab });

export function wireGit(): void {
  setGitViews(gitViews());
  setActionsRunOpener(openActionsRun);
  wireGitChanges();
  wireGitGraph();
}
