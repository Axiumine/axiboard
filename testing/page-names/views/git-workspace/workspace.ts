// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/git-workspace/workspace.ts (project-git-view.js's helpers), for the tests that drive a page
// by them (testing/page-names/README.md).
import {
  buildGitChangeTree, gitChangesConfirm, gitDiffLines, gitTabState, gitTreeRows, projectGitView, renderProjectGitWorkspace,
  setProjectGitView,
} from '../../../../src/renderer/views/git-workspace/workspace';
import { pageWindow } from '../../publish';

export function installGitWorkspace(target: Record<string, unknown> = pageWindow()): void {
  target.gitTabState = gitTabState;
  target.projectGitView = projectGitView;
  target.setProjectGitView = setProjectGitView;
  target.renderProjectGitWorkspace = renderProjectGitWorkspace;
  target.gitDiffLines = gitDiffLines;
  target.buildGitChangeTree = buildGitChangeTree;
  target.gitTreeRows = gitTreeRows;
  target.gitChangesConfirm = gitChangesConfirm;
}
