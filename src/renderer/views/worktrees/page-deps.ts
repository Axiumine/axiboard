// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Worktrees tab calls outside its own folder: the menu, the session launchers, the
// project page's tabs and the Git views, imported from the modules that define them. The modules
// of this folder call them as pageDeps.X(...), looked up when used, so a test can stand in for one
// (testing/worktrees-vm.js points a key at the test's stub for a call and puts it back after) and
// the import cycles between the views stay harmless.
//
// launchNewSession is app/shell/open-session.ts's, through the chain of its wrappers (a project
// window or a session window wraps it: app/shell/replaceable.ts).
import { launchNewSession } from '../../app/shell/open-session';
import { showContextMenu } from '../../ui/context-menu';
import { ICONS } from '../../ui/icons';
import { fileIconHtml } from '../../ui/file-icons';
import { withReveal } from '../sidebar/reveal';
import { launchTerminalSession, resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { showNewSessionDialog } from '../dialogs/dialogs';
import { projectHelpers } from '../projects/helpers-island';
import { attachFolderAsk } from '../projects/menus-items';
import { renderOverview } from '../project-page/overview-page';
import { showProjectTab } from '../project-page/routing';
import { gitDiffLines, gitTabState, projectGitView, setProjectGitView } from '../git-workspace/workspace';
import { gitGraphSaveUiPrefs, gitGraphState } from '../git-graph/state';
import { knOpenImpact } from '../knowledge/links';
import { plainProject, projectOnScreen, tabOfView, viewsTab } from '../git-workspace/vcs-scope';
import type { MenuEntry, MenuPosition } from '../../ui/menu-model';
import type { LaunchOptions } from '../dialogs/session-launch';
import type { GgState } from '../git-graph/types';
import type { LaunchTarget, PProject, PSession } from '../projects/types';
import type { WtActionProject } from './worktrees-actions';
import type { LiveSession } from './worktrees-list';
import type { WtProject } from './worktrees-tab';

// From the callee: naming knowledge/state here would tie this module to it too.
type KnProject = Parameters<typeof knOpenImpact>[0];

/** The methods say what the tab passes; what the callee takes is written where each is made (a method's parameter may be narrower). */
export interface WtPageDeps {
  launchNewSession(target: LaunchTarget, options: LaunchOptions): unknown;
  showContextMenu(items: readonly MenuEntry[], position: MenuPosition): unknown;
  attachFolderAsk(project: WtActionProject): unknown;
  showNewSessionDialog(target: LaunchTarget, runtime: string): unknown;
  launchTerminalSession(target: LaunchTarget): unknown;
  resolveDefaultSessionOptions(target: LaunchTarget): Promise<LaunchOptions>;
  launchTargetFor(project: WtActionProject): LaunchTarget;
  setProjectTab(project: WtActionProject, tab: string): unknown;
  selectedProject(): WtProject | null | undefined;
  projectTab(project: WtActionProject): unknown;
  projectGitView(project: WtActionProject): unknown;
  setProjectGitView(project: WtActionProject, view: string): unknown;
  showProjectTab(project: WtActionProject, tab: string): unknown;
  renderOverview(): unknown;
  gitTabState(projectId: string): { selectedRepo?: string | null };
  gitGraphState(projectId: string): GgState;
  gitGraphSaveUiPrefs(projectId: string, state: GgState): unknown;
  gitDiffLines(diff: unknown): string;
  fileIconHtml(name: string, options?: { dir?: boolean; open?: boolean }): string;
  knOpenImpact(project: WtActionProject, folder: string, against: string, ref: string): unknown;
  sessionTitle(session: LiveSession): string;
  sessionActivity(session: LiveSession): string;
  cliIcon(session: LiveSession, size: number): string;
  /** The terminal icon of the menus. */
  terminalIcon(size: number): string;
  /** The icon of "Open in Finder…" (a folder opening in the file manager). */
  folderOpenIcon(size: number): string;
}

/**
 * What the page offers beyond the always-there calls: every view is part of every window that has
 * this tab, so each is true. The unit tests of a page without one set it to false for the call
 * (the Git tab's state, the Git Graph's state and prefs saver, the Git Graph and Impact menu rows,
 * the file icons and the diff lines of the Git tab).
 */
export interface WtPageHas {
  gitTabState: boolean;
  gitGraphState: boolean;
  gitGraphSaveUiPrefs: boolean;
  gitGraph: boolean;
  impact: boolean;
  fileIcons: boolean;
  gitDiffLines: boolean;
}

export const pageHas: WtPageHas = {
  gitTabState: true,
  gitGraphState: true,
  gitGraphSaveUiPrefs: true,
  gitGraph: true,
  impact: true,
  fileIcons: true,
  gitDiffLines: true,
};

export const pageDeps: WtPageDeps = {
  launchNewSession: (target, options) => launchNewSession(target, options),
  showContextMenu: (items, position) => showContextMenu(items, position),
  attachFolderAsk: (project: PProject) => attachFolderAsk(plainProject(project)),
  showNewSessionDialog: (target, runtime) => showNewSessionDialog(target, runtime),
  // The page's global was the opener wrapper (a session to type in takes the keyboard), as withReveal publishes it.
  launchTerminalSession: (target) => withReveal('launchTerminalSession', launchTerminalSession)(target),
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target),
  launchTargetFor: (project: PProject) => projectHelpers().launchTargetFor(plainProject(project)),
  setProjectTab: (project: PProject, tab) => projectHelpers().setProjectTab(plainProject(project), tabOfView(project, tab)),
  selectedProject: () => projectOnScreen<PProject>(projectHelpers().selectedProject(), (project) => projectHelpers().projectTab(project)),
  projectTab: (project: PProject) => viewsTab<PProject>(project, (plain) => projectHelpers().projectTab(plain)),
  projectGitView: (project) => projectGitView(project),
  setProjectGitView: (project, view) => setProjectGitView(project, view),
  showProjectTab: (project: PProject, tab) => showProjectTab(plainProject(project), tabOfView(project, tab)),
  renderOverview: () => renderOverview(),
  gitTabState: (projectId) => gitTabState(projectId),
  gitGraphState: (projectId) => gitGraphState(projectId),
  gitGraphSaveUiPrefs: (projectId, state) => gitGraphSaveUiPrefs(projectId, state),
  gitDiffLines: (diff) => gitDiffLines(diff),
  fileIconHtml: (name, options) => fileIconHtml(name, options),
  knOpenImpact: (project: KnProject, folder, against, ref) => knOpenImpact(project, folder, against, ref),
  sessionTitle: (session: PSession) => projectHelpers().sessionTitle(session),
  sessionActivity: (session: PSession) => projectHelpers().sessionActivity(session),
  cliIcon: (session: PSession, size) => projectHelpers().cliIcon(session, size),
  terminalIcon: (size) => ICONS.terminal(size),
  folderOpenIcon: (size) => ICONS.folderOpen(size),
};
