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
import { gitGraphRefreshAfterCommit } from '../git-graph/data';
import { gitChangesConfirm, projectGitView } from '../git-workspace/workspace';
import { knImpactButtonHtml, knIsAttached, knOpenImpact } from '../knowledge/links';
import type { KnProject } from '../knowledge/state';
import { projectOnScreen, viewsTab } from '../git-workspace/vcs-scope';
import { projectHelpers } from '../projects/helpers-island';
import { shareViewerDraft } from '../viewer/viewer-panel';
import { gitChangesRefreshAfterCommit } from './changes-store';
import { gitCommitToast, openCommitDialog } from './commit-dialog';
import type { Project } from './changes-store';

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
  openCommitDialog: (params?: Parameters<typeof openCommitDialog>[0]): ReturnType<typeof openCommitDialog> => openCommitDialog(params),
  gitGraphOpenDialog: (options: Parameters<typeof gitGraphOpenDialog>[0]): ReturnType<typeof gitGraphOpenDialog> => gitGraphOpenDialog(options),
  gitGraphRefreshAfterCommit: (projectId: string): void => gitGraphRefreshAfterCommit(projectId),
  gitChangesRefreshAfterCommit: (projectId: string): void => gitChangesRefreshAfterCommit(projectId),
  /** A test hook, not a page global: a stand-in for the commit toast where the DOM is a fake. */
  gitCommitToastStandIn: (text: string): void => gitCommitToast(text),
};
