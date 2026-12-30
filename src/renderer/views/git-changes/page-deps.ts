// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Changes tab asks of the rest of the page, imported and called through
// one object: the project page's selected project and tabs, the file icons, the
// context menu, the viewers' draft sharing, the Git Graph's dialog and refresh,
// and the tab's own commit dialog and confirm. In the page these are the
// functions themselves. The tests' seam: testing/page-deps.js points each at
// the stub a test put on the window under the same name (the commit toast's
// stand-in is a test hook: no page defines it).
import { fileIconHtml } from '../../ui/file-icons';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry, MenuPosition } from '../../ui/context-menu';
import { gitGraphOpenDialog } from '../git-graph/dialogs/dialogs';
import type { gitGraphRefreshAfterCommit } from '../git-graph/data';
import { gitChangesConfirm, projectGitView } from '../git-workspace/workspace';
import { knImpactButtonHtml, knIsAttached, knOpenImpact } from '../knowledge/links';
import type { KnProject } from '../knowledge/state';
import { projectOnScreen, viewsTab } from '../git-workspace/vcs-scope';
import { projectHelpers } from '../projects/helpers-island';
import { shareViewerDraft } from '../viewer/viewer-panel';
import type { gitChangesRefreshAfterCommit, Project } from './changes-store';
import type { gitCommitToast, openCommitDialog } from './commit-dialog';
import { lateBound } from '../../state/late-bound';

/** What the modules above this one do for the Changes: given by app/wire/git.ts. */
export interface GitChangesCalls {
  gitGraphRefreshAfterCommit: typeof gitGraphRefreshAfterCommit;
  gitChangesRefreshAfterCommit: typeof gitChangesRefreshAfterCommit;
  gitCommitToast: typeof gitCommitToast;
  openCommitDialog: typeof openCommitDialog;
}

let givenCalls: GitChangesCalls | null = null;

export function setGitChangesCalls(given: GitChangesCalls): void {
  givenCalls = given;
}

const calls = lateBound<GitChangesCalls>(() => {
  if (!givenCalls) throw new ReferenceError('the calls of the Changes are not wired');
  return givenCalls;
});

export const pageDeps = {
  selectedProject: (): Project | null | undefined => projectOnScreen<Project>(projectHelpers().selectedProject(), (project) => projectHelpers().projectTab(project)),
  projectTab: (project: Project): string => viewsTab(project, (plain) => projectHelpers().projectTab(plain)),
  projectGitView: (project: Project): string => projectGitView(project),
  fileIconHtml: (name: string, opts?: { dir: boolean; open: boolean }): string => fileIconHtml(name, opts),
  showContextMenu: (items: readonly MenuEntry[], position?: MenuPosition | null): unknown => showContextMenu(items, position),
  knImpactButtonHtml: (): string => knImpactButtonHtml(),
  knIsAttached: (project: KnProject | null | undefined, folderPath: string | null | undefined): boolean => knIsAttached(project, folderPath),
  knOpenImpact: (project: KnProject, folder: string, against?: string, ref?: string): void => knOpenImpact(project, folder, against, ref),
  gitChangesConfirm: (question: Parameters<typeof gitChangesConfirm>[0]): Promise<boolean> => gitChangesConfirm(question),
  shareViewerDraft: (change: Parameters<typeof shareViewerDraft>[0]): void => shareViewerDraft(change),
  openCommitDialog: (params?: Parameters<typeof openCommitDialog>[0]): ReturnType<typeof openCommitDialog> => calls.openCommitDialog(params),
  gitGraphOpenDialog: (options: Parameters<typeof gitGraphOpenDialog>[0]): ReturnType<typeof gitGraphOpenDialog> => gitGraphOpenDialog(options),
  gitGraphRefreshAfterCommit: (projectId: string): void => calls.gitGraphRefreshAfterCommit(projectId),
  gitChangesRefreshAfterCommit: (projectId: string): void => calls.gitChangesRefreshAfterCommit(projectId),
  /** A test hook, not a page global: a stand-in for the commit toast where the DOM is a fake. */
  gitCommitToastStandIn: (text: string): void => calls.gitCommitToast(text),
};
