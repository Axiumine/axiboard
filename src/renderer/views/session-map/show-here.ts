// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's own window is opened on from the session map: a session in its Sessions tab, or a file in its Files.
import type { TabWindowAction } from '../../../common/ipc/overview-api';
import { filesRootFor, relativeIn } from '../files-common/paths';
import { revealInProjectTree } from '../project-files/files-reveal';
import { projectWindow, showProjectHere } from '../project-page/project-window';
import { projectHelpers } from '../projects/helpers-island';

export function showHere(action: TabWindowAction): void {
  const project = projectHelpers().findTreeProject(projectWindow()?.projectId);
  if (action.op !== 'show-here' || !project) return;
  if ('session' in action) {
    void showProjectHere(project, 'sessions', action.session);
    return;
  }
  const root = filesRootFor(project, action.file);
  if (root) void revealInProjectTree(project, root, relativeIn(root, action.file));
}
