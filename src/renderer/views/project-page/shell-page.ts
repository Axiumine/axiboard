// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project page shell (R20b, first half) calls and reads of the rest of the page, typed here,
// in one place. Since R23e each one is an import of the module that defines it, called when it is
// used (a lambda: never read at module load); the views that import this one are given to it
// (page-seams.ts). The project
// helpers and the project flows are the objects their island modules build when the page installs
// them (projectHelpers(), projectFlows()). The old version, which looked every name up on window, is
// the double testing/page-doubles/project-page-shell-page.ts, used by the classic test bundles.
import { app, el } from '../../app/shell/state';
import { sessionEventTime } from '../../app/shell/activity';
import { fitAndScroll } from '../../terminal/terminal-manager';
import { setupWindowPin } from '../../ui/tool-window';
import { showContextMenu } from '../../ui/context-menu';
import { parsePlan, parseTodos } from '../../../../shared/src/plan-parser';
import { projectHelpers } from '../projects/helpers-island';
import { projectFlows } from '../project-flows/island';
import { PLAN_TABS } from '../projects/ui-state';
import { groupSessions, paneGroupMode, sessionsWithoutProject } from '../projects/drawers-model';
import { refreshProjectDrawer, refreshProjectDrawers, setSessionGroupMode } from '../projects/drawers-render';
import { renderProjectList } from '../projects/list-render';
import { attachFolderAsk, projectMenuItems, showNewSessionMenu, trackMenuItems } from '../projects/menus-items';
import { openProjectNote, renderNoteWindow } from '../files/note-panel';
import { showProjectScheduleMenu } from '../schedules/schedule-menus';
import { drawWithFilesViewFromMain, leaveFilesViewForWindow, renderFilesTab } from '../project-files/files-tab';
import { renderProjectGitWorkspace, projectGitView } from '../git-workspace/workspace';
import { renderFactoryTab } from '../factory/factory-island';
import { renderActivityTab } from '../activity/activity-island';
import { repoWebLinks } from '../project-env/island';
import { gitGraphRenderCompareView } from '../git-graph/compare/compare';
import { gitGraphRenderFileWindow } from '../git-graph/file-view';
import { renderProjectGitTab } from '../git-changes/GitChangesView';
import { closeSessionOverview, isSessionOverviewOpen, overviewProjectScope } from '../overview/overview';
import { archivedCounts, loadProjectFiles, fileContent } from './project-files';
import { lazy, method } from './lazy';
import { shellPageViews as views } from './page-seams';
import type * as TaskRunner from '../task-runner/task-runner';
import type { SplitGroup } from '../projects/split-groups';
import type { TaskPseudoProject } from '../projects/helpers';
import type { PFolder, PProject, PSession, PTrack, ProjectNavigation } from '../projects/types';
import type { MenuEntry } from '../../ui/menu-model';

type MenuAnchor = { anchor: Element } | { x: number; y: number };

// ---- State the shell reads (the app shell's state, the task runner, the Projects view) ----

/** The page's state, read when asked for. */
export const state = {
  /** The shell: the Projects tab's list container. */
  projectsContent: (): HTMLElement | null => el('projectsContent'),
  /** The shell: how many sessions a list shows before "+ N more". */
  visibleSessionCount: (): number => app.visibleSessionCount,
  /** task-runner.js: the task log on screen, or none. */
  activeTaskView: (): unknown => views.taskRunner.taskViewOnScreen(),
  /** The tabs that draw the plan data (Plan, Todos). */
  planTabs: (): ReadonlySet<string> => PLAN_TABS,
};

/** The page's functions, by their global names. */
export const call = {
  // The project helpers (views/projects/helpers)
  selectedProject: method<() => PProject | null | undefined>((...args) => projectHelpers().selectedProject(...args)),
  findTreeProject: method<(id: string | null | undefined) => PProject | null | undefined>((...args) => projectHelpers().findTreeProject(...args)),
  projectNavigation: method<(project: PProject) => ProjectNavigation>((...args) => projectHelpers().projectNavigation(...args)),
  projectTab: method<(project: PProject) => string>((...args) => projectHelpers().projectTab(...args)),
  setProjectTab: method<(project: { id: string }, tab: string) => void>((...args) => projectHelpers().setProjectTab(...args)),
  projectTabSession: method<(project: PProject) => PSession | null>((...args) => projectHelpers().projectTabSession(...args)),
  rememberProjectOverview: method<(project: PProject) => void>((...args) => projectHelpers().rememberProjectOverview(...args)),
  rememberProjectSession: method<(project: PProject, sessionId: string) => void>((...args) => projectHelpers().rememberProjectSession(...args)),
  showTabSession: method<(session: PSession) => void>((...args) => projectHelpers().showTabSession(...args)),
  projectForSession: method<(session: PSession | null | undefined) => { project: PProject } | null | undefined>((...args) => projectHelpers().projectForSession(...args)),
  projectSessionsAll: method<(project: PProject) => PSession[]>((...args) => projectHelpers().projectSessionsAll(...args)),
  archivedSessionsOf: method<(project: PProject, trackKey: string) => PSession[]>((...args) => projectHelpers().archivedSessionsOf(...args)),
  sessionState: method<(session: PSession) => string>((...args) => projectHelpers().sessionState(...args)),
  sessionTitle: method<(session: PSession) => string>((...args) => projectHelpers().sessionTitle(...args)),
  sessionEventTime: lazy<(session: PSession) => number>(() => sessionEventTime),
  sessionTabState: method<(project: PProject) => string>((...args) => projectHelpers().sessionTabState(...args)),
  groupState: method<(sessions: PSession[]) => string>((...args) => projectHelpers().groupState(...args)),
  stateDot: method<(state: string, extraClass?: string) => string>((...args) => projectHelpers().stateDot(...args)),
  markHtml: method<(project: PProject, size?: number, extraClass?: string) => string>((...args) => projectHelpers().markHtml(...args)),
  projectStatusChip: method<(project: PProject) => string>((...args) => projectFlows().projectStatusChip(...args)),
  trackColors: method<(project: PProject, track: PTrack | null) => { fg: string; bg: string }>((...args) => projectHelpers().trackColors(...args)),
  taskPseudoProject: method<(project: PProject) => TaskPseudoProject>((...args) => projectHelpers().taskPseudoProject(...args)),
  runningTasksFor: method<(project: PProject) => number>((...args) => projectHelpers().runningTasksFor(...args)),
  scheduleButtonHtml: method<(project: PProject, id: string) => string>((...args) => projectHelpers().scheduleButtonHtml(...args)),
  updateProjectStatusDots: method<() => void>((...args) => projectHelpers().updateProjectStatusDots(...args)),
  updateProjectHeaderStatus: method<(project: PProject) => void>((...args) => projectHelpers().updateProjectHeaderStatus(...args)),
  hideSessionHoverPreview: method<() => void>((...args) => projectHelpers().hideSessionHoverPreview(...args)),
  buildSessionRow: method<(project: PProject, session: PSession, options?: { showTrack?: boolean; className?: string; hoverPreview?: boolean }) => HTMLElement>((...args) => projectHelpers().buildSessionRow(...args)),
  saveProjectsUi: method<() => void>((...args) => projectHelpers().saveProjectsUi(...args)),
  launchFromTrack: method<(project: PProject, track: PTrack | null, anchor: Element) => unknown>((...args) => projectHelpers().launchFromTrack(...args)),
  // The sidebar's list, drawers and menus (views/projects, R20a)
  renderProjectList: lazy<() => void>(() => renderProjectList),
  refreshProjectDrawer: lazy<(projectId: string) => void>(() => refreshProjectDrawer),
  refreshProjectDrawers: lazy<() => void>(() => refreshProjectDrawers),
  setSessionGroupMode: lazy<(mode: string) => void>(() => setSessionGroupMode),
  paneGroupMode: lazy<(project: PProject) => string>(() => paneGroupMode),
  groupSessions: lazy<(project: PProject, mode: string) => Array<{ key: string; unlimited?: boolean; sessions: PSession[]; splits?: SplitGroup[] }>>(() => groupSessions),
  sessionsWithoutProject: lazy<() => Array<{ folder: { projectPath: string }; sessions: PSession[]; splits?: SplitGroup[] }>>(() => sessionsWithoutProject),
  trackMenuItems: lazy<(project: PProject, track: PTrack) => MenuEntry[]>(() => trackMenuItems),
  projectMenuItems: lazy<(project: PProject, options: { fromPage: boolean }) => MenuEntry[]>(() => projectMenuItems),
  showNewSessionMenu: lazy<(project: PProject, track: PTrack | null, anchor: Element) => unknown>(() => showNewSessionMenu),
  showContextMenu: lazy<(items: readonly MenuEntry[], at: MenuAnchor) => unknown>(() => showContextMenu),
  // The project flows, the dialogs and the popovers of the page
  attachFolderAsk: lazy<(project: PProject) => unknown>(() => attachFolderAsk),
  detachFolderFlow: method<(project: PProject, folder: PFolder) => unknown>((...args) => projectFlows().detachFolderFlow(...args)),
  promptNewTrack: method<(project: PProject) => unknown>((...args) => projectFlows().promptNewTrack(...args)),
  openProjectNote: lazy<(project: PProject) => unknown>(() => openProjectNote),
  showTaskPopover: lazy<typeof TaskRunner.showTaskPopover>(() => views.taskRunner.showTaskPopover),
  showProjectScheduleMenu: lazy<(project: PProject, anchor: Element) => unknown>(() => showProjectScheduleMenu),
  // The tabs of the page (other converted modules and the second half of this one)
  renderNoteWindow: lazy<(project: PProject, body: HTMLElement) => void>(() => renderNoteWindow),
  renderSettings: lazy<(project: PProject, body: HTMLElement) => void>(() => views.settings.renderSettings),
  renderFilesTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderFilesTab),
  renderPlanTab: lazy<(project: PProject, body: HTMLElement, tab: string) => void>(() => views.planTab.renderPlanTab),
  renderProjectGitWorkspace: lazy<(project: PProject, body: HTMLElement) => void>(() => renderProjectGitWorkspace),
  renderKnowledgeTab: lazy<(project: PProject, body: HTMLElement) => void>(() => views.knowledge.renderKnowledgeTab),
  renderEnvTab: lazy<(project: PProject, body: HTMLElement) => void>(() => views.env.renderEnvTab),
  renderFactoryTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderFactoryTab),
  renderMergeQueueTab: lazy<(project: PProject, body: HTMLElement) => void>(() => views.mergeQueue.renderMergeQueueTab),
  renderWorkboardTab: lazy<(project: PProject, body: HTMLElement) => void>(() => views.workboard.renderWorkboardTab),
  leaveWorkboardTab: lazy<() => void>(() => views.workboard.leaveWorkboardTab),
  renderActivityTab: lazy<(project: PProject, body: HTMLElement, onLeave: () => void) => void>(() => renderActivityTab),
  loadProjectFiles: lazy<(project: PProject) => Promise<unknown>>(() => loadProjectFiles),
  fileContent: lazy<(project: PProject, name: string) => string | null>(() => fileContent),
  archivedCounts: lazy<typeof archivedCounts>(() => archivedCounts),
  parsePlan: lazy<(text: string | null) => { phases: unknown[]; done: number }>(() => parsePlan),
  parseTodos: lazy<(text: string | null) => Array<{ done: boolean }>>(() => parseTodos),
  gitGraphRenderCompareView: lazy<typeof gitGraphRenderCompareView>(() => gitGraphRenderCompareView),
  gitGraphRenderFileWindow: lazy<typeof gitGraphRenderFileWindow>(() => gitGraphRenderFileWindow),
  renderProjectGitTab: lazy<typeof renderProjectGitTab>(() => renderProjectGitTab),
  drawWithFilesViewFromMain: lazy<(project: PProject, draw: () => unknown) => void>(() => drawWithFilesViewFromMain),
  setupWindowPin: lazy<(pin: HTMLElement | null) => void>(() => setupWindowPin),
  // The terminals and the page (the app shell, terminal-manager)
  hideAllViewers: lazy<() => void>(() => views.plans.hideAllViewers),
  fitAndScroll: lazy<typeof fitAndScroll>(() => fitAndScroll),
};

/**
 * What `maybe` holds: those typed `| undefined` are called behind a guard, as the double of the classic
 * test bundles gives them (absent when the page world has no stub of that name).
 */
interface GuardedFunctions {
  repoWebLinkHtml: ((folderPath: string) => string) | undefined;
  bindRepoWebLinks: ((root: Element | null) => void) | undefined;
  leaveFilesViewForWindow: ((project: PProject) => void) | undefined;
  sessionsTabMode: ((project: PProject) => string) | undefined;
  setSessionsTabMode: ((project: PProject, mode: string) => void) | undefined;
  projectHasOpenSessions: ((project: PProject) => boolean) | undefined;
  showProjectCards: (project: PProject) => void;
  showProjectChat: (project: PProject) => void;
  showProjectTerminal: (project: PProject) => void;
  syncSessionsBar: (() => void) | undefined;
  closeSessionOverview: ((reason: string) => void) | undefined;
  overviewProjectScope: (() => unknown) | undefined;
  isSessionOverviewOpen: (() => boolean) | undefined;
  projectGitView: ((project: PProject) => string) | undefined;
  applyWorktreeSessionCounts: ((project: PProject) => void) | undefined;
}

/**
 * Functions the legacy code called behind a `typeof x === 'function'` guard. The guard protected the
 * load order of the classic scripts: every module below is installed by the islands bundle of
 * index.html, which is the only page that runs the project page (the project window and the session
 * window are the same index.html), so each one is always there and these are plain lambdas now. The
 * call sites keep their `maybe.x ? ... : ...` and `maybe.x?.()` shapes: they branch only in the
 * classic test bundles, which use the double of this module, where a stub can be absent.
 */
export const maybe: GuardedFunctions = {
  repoWebLinkHtml: (folderPath: string): string => repoWebLinks().repoWebLinkHtml(folderPath),
  bindRepoWebLinks: (root: Element | null): void => repoWebLinks().bindRepoWebLinks(root),
  leaveFilesViewForWindow: (project: PProject): void => leaveFilesViewForWindow(project),
  // sessions-tab.js
  sessionsTabMode: (project: PProject): string => views.sessionsTab.sessionsTabMode(project),
  setSessionsTabMode: (project: PProject, mode: string): void => views.sessionsTab.setSessionsTabMode(project, mode),
  projectHasOpenSessions: (project: PProject): boolean => views.sessionsTab.projectHasOpenSessions(project),
  showProjectCards: (project: PProject): void => views.sessionsTab.showProjectCards(project),
  showProjectChat: (project: PProject): void => views.sessionsTab.showProjectChat(project),
  showProjectTerminal: (project: PProject): void => views.sessionsTab.showProjectTerminal(project),
  syncSessionsBar: (): void => views.sessionsTab.syncSessionsBar(),
  // The Session Overview (views/overview, R18a)
  closeSessionOverview: (reason: string): void => closeSessionOverview(reason),
  overviewProjectScope: (): unknown => overviewProjectScope(),
  isSessionOverviewOpen: (): boolean => isSessionOverviewOpen(),
  // The Git tab
  projectGitView: (project: PProject): string => projectGitView(project),
  applyWorktreeSessionCounts: (project: PProject): void => views.worktrees.applyWorktreeSessionCounts(project),
};
