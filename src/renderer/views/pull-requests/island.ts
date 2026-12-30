// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab (R10a, R10b): renderProjectPullRequestsTab, the Git workspace's entry, is imported by its
// callers (the golden flows drive it by its name on a test page: testing/page-names/views/pull-requests/island.ts); the
// helpers the Actions tab borrows (prTabState, prRelative...) are imported by views/actions/page-deps.ts.
// The window's focus listener of the legacy view is installed here: a module touches no page global at its top level.
import { showStartItemMenu } from '../project-page/start-menu';
import { pageDeps } from './page-deps';
import { installPullRequestsFocus } from './tab';
import type { Project } from './tab';

/** The page's project, as the start menu holds it: the same one (the overload says so). */
function menuProject(project: Project): Parameters<typeof showStartItemMenu>[0];
function menuProject(project: Project): object {
  return project;
}

export function installPullRequestsIsland(): void {
  installPullRequestsFocus();
  Object.assign(pageDeps, {
    startMenu: (project, item, anchor) => showStartItemMenu(menuProject(project), item, anchor),
  } satisfies Partial<typeof pageDeps>);
}
