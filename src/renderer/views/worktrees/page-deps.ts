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

/** A project, a worktree or a session as the callee takes it: these modules keep their own loose types. */
type Loose = never;

export interface WtPageDeps {
  launchNewSession(target: unknown, options: unknown): unknown;
  showContextMenu(items: unknown, position: unknown): unknown;
  attachFolderAsk(project: unknown): unknown;
  showNewSessionDialog(target: unknown, runtime: string): unknown;
  launchTerminalSession(target: unknown): unknown;
  resolveDefaultSessionOptions(target: unknown): Promise<Record<string, unknown>>;
  launchTargetFor(project: unknown): Record<string, unknown>;
  setProjectTab(project: unknown, tab: string): unknown;
  selectedProject(): { id?: string } | null | undefined;
  projectTab(project: unknown): unknown;
  projectGitView(project: unknown): unknown;
  setProjectGitView(project: unknown, view: string): unknown;
  showProjectTab(project: unknown, tab: string): unknown;
  renderOverview(): unknown;
  gitTabState(projectId: string): { selectedRepo: string | null };
  gitGraphState(projectId: string): Record<string, unknown>;
  gitGraphSaveUiPrefs(projectId: string, state: Record<string, unknown>): unknown;
  gitDiffLines(diff: unknown): string;
  fileIconHtml(name: string, options?: { dir?: boolean; open?: boolean }): string;
  knOpenImpact(project: unknown, folder: string, against: string, ref: string): unknown;
  sessionTitle(session: unknown): string;
  sessionActivity(session: unknown): string;
  cliIcon(session: unknown, size: number): string;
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
  launchNewSession: (target, options) => launchNewSession(target as Loose, options as Loose),
  showContextMenu: (items, position) => showContextMenu(items as Loose, position as Loose),
  attachFolderAsk: (project) => attachFolderAsk(project as Loose),
  showNewSessionDialog: (target, runtime) => showNewSessionDialog(target as Loose, runtime),
  // The page's global was the opener wrapper (a session to type in takes the keyboard), as withReveal publishes it.
  launchTerminalSession: (target) => withReveal('launchTerminalSession', launchTerminalSession)(target as Loose),
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target as Loose) as Promise<Record<string, unknown>>,
  launchTargetFor: (project) => projectHelpers().launchTargetFor(project as Loose) as unknown as Record<string, unknown>,
  setProjectTab: (project, tab) => projectHelpers().setProjectTab(project as Loose, tab),
  selectedProject: () => projectHelpers().selectedProject(),
  projectTab: (project) => projectHelpers().projectTab(project as Loose),
  projectGitView: (project) => projectGitView(project as Loose),
  setProjectGitView: (project, view) => setProjectGitView(project as Loose, view),
  showProjectTab: (project, tab) => showProjectTab(project as Loose, tab),
  renderOverview: () => renderOverview(),
  gitTabState: (projectId) => gitTabState(projectId) as unknown as { selectedRepo: string | null },
  gitGraphState: (projectId) => gitGraphState(projectId) as unknown as Record<string, unknown>,
  gitGraphSaveUiPrefs: (projectId, state) => gitGraphSaveUiPrefs(projectId, state as Loose),
  gitDiffLines: (diff) => gitDiffLines(diff),
  fileIconHtml: (name, options) => fileIconHtml(name, options),
  knOpenImpact: (project, folder, against, ref) => knOpenImpact(project as Loose, folder, against, ref),
  sessionTitle: (session) => projectHelpers().sessionTitle(session as Loose),
  sessionActivity: (session) => projectHelpers().sessionActivity(session as Loose),
  cliIcon: (session, size) => projectHelpers().cliIcon(session as Loose, size),
  terminalIcon: (size) => ICONS.terminal(size),
  folderOpenIcon: (size) => ICONS.folderOpen(size),
};
