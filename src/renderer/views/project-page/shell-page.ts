// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project page shell (R20b, first half) calls and reads of the rest of the page, typed here,
// in one place. Since R23e each one is an import of the module that defines it, called when it is
// used (a lambda: never read at module load, the modules import each other in a cycle). The project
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
import { showProjectScheduleMenu } from '../schedules/schedules-model';
import { showTaskPopover, taskViewOnScreen } from '../task-runner/task-runner';
import { drawWithFilesViewFromMain, leaveFilesViewForWindow, renderFilesTab } from '../project-files/files-tab';
import { renderProjectGitWorkspace, projectGitView } from '../git-workspace/workspace';
import { renderKnowledgeTab } from '../knowledge/state';
import { renderEnvTab } from '../project-env/env-island';
import { renderFactoryTab } from '../factory/factory-island';
import { renderActivityTab } from '../activity/activity-island';
import { repoWebLinks } from '../project-env/island';
import { gitGraphRenderCompareView } from '../git-graph/compare/compare';
import { gitGraphRenderFileWindow } from '../git-graph/file-view';
import { renderProjectGitTab } from '../git-changes/GitChangesView';
import { hideAllViewers } from '../plans/controller';
import { applyWorktreeSessionCounts } from '../worktrees/worktrees-tab';
import { projectHasOpenSessions, setSessionsTabMode, sessionsTabMode, showProjectCards, showProjectChat, showProjectTerminal, syncSessionsBar } from '../sessions-tab/sessions-tab';
import { closeSessionOverview, isSessionOverviewOpen, overviewProjectScope } from '../overview/overview';
import { archivedCounts, loadProjectFiles, fileContent } from './project-files';
import { renderPlanTab } from './plan-tab';
import { renderSettings } from './settings';
import { renderSideCards } from './side-cards';
import { lazy } from './lazy';
import type { SplitGroup } from '../projects/split-groups';
import type { PFolder, PProject, PSession, PTrack, ProjectNavigation } from '../projects/types';

type MenuAnchor = { anchor: Element } | { x: number; y: number };

// ---- State the shell reads (the app shell's state, the task runner, the Projects view) ----

/** The page's state, read when asked for. */
export const state = {
  /** The shell: the Projects tab's list container. */
  projectsContent: (): HTMLElement | null => el('projectsContent'),
  /** The shell: how many sessions a list shows before "+ N more". */
  visibleSessionCount: (): number => app.visibleSessionCount,
  /** task-runner.js: the task log on screen, or none. */
  activeTaskView: (): unknown => taskViewOnScreen(),
  /** The tabs that draw the plan data (Plan, Todos). */
  planTabs: (): ReadonlySet<string> => PLAN_TABS,
};

/** The page's functions, by their global names. */
export const call = {
  // The project helpers (views/projects/helpers)
  selectedProject: lazy<() => PProject | null | undefined>(() => projectHelpers().selectedProject),
  findTreeProject: lazy<(id: string | null | undefined) => PProject | null | undefined>(() => projectHelpers().findTreeProject),
  projectNavigation: lazy<(project: PProject) => ProjectNavigation>(() => projectHelpers().projectNavigation),
  projectTab: lazy<(project: PProject) => string>(() => projectHelpers().projectTab),
  setProjectTab: lazy<(project: { id: string }, tab: string) => void>(() => projectHelpers().setProjectTab),
  projectTabSession: lazy<(project: PProject) => PSession | null>(() => projectHelpers().projectTabSession),
  rememberProjectOverview: lazy<(project: PProject) => void>(() => projectHelpers().rememberProjectOverview),
  rememberProjectSession: lazy<(project: PProject, sessionId: string) => void>(() => projectHelpers().rememberProjectSession),
  showTabSession: lazy<(session: PSession) => void>(() => projectHelpers().showTabSession),
  projectForSession: lazy<(session: PSession | null | undefined) => { project: PProject } | null | undefined>(() => projectHelpers().projectForSession),
  projectSessionsAll: lazy<(project: PProject) => PSession[]>(() => projectHelpers().projectSessionsAll),
  archivedSessionsOf: lazy<(project: PProject, trackKey: string) => PSession[]>(() => projectHelpers().archivedSessionsOf),
  sessionState: lazy<(session: PSession) => string>(() => projectHelpers().sessionState),
  sessionTitle: lazy<(session: PSession) => string>(() => projectHelpers().sessionTitle),
  sessionEventTime: lazy<(session: PSession) => number>(() => sessionEventTime),
  sessionTabState: lazy<(project: PProject) => string>(() => projectHelpers().sessionTabState),
  groupState: lazy<(sessions: PSession[]) => string>(() => projectHelpers().groupState),
  stateDot: lazy<(state: string, extraClass?: string) => string>(() => projectHelpers().stateDot),
  markHtml: lazy<(project: PProject, size?: number, extraClass?: string) => string>(() => projectHelpers().markHtml),
  projectStatusChip: lazy<(project: PProject) => string>(() => projectFlows().projectStatusChip),
  trackColors: lazy<(project: PProject, track: PTrack | null) => { fg: string; bg: string }>(() => projectHelpers().trackColors),
  taskPseudoProject: lazy<(project: PProject) => { projectPaths: string[] }>(() => projectHelpers().taskPseudoProject),
  runningTasksFor: lazy<(project: PProject) => number>(() => projectHelpers().runningTasksFor),
  scheduleButtonHtml: lazy<(project: PProject, id: string) => string>(() => projectHelpers().scheduleButtonHtml),
  updateProjectStatusDots: lazy<() => void>(() => projectHelpers().updateProjectStatusDots),
  updateProjectHeaderStatus: lazy<(project: PProject) => void>(() => projectHelpers().updateProjectHeaderStatus),
  hideSessionHoverPreview: lazy<() => void>(() => projectHelpers().hideSessionHoverPreview),
  buildSessionRow: lazy<(project: PProject, session: PSession, options?: { showTrack?: boolean; className?: string; hoverPreview?: boolean }) => HTMLElement>(() => projectHelpers().buildSessionRow),
  saveProjectsUi: lazy<() => void>(() => projectHelpers().saveProjectsUi),
  launchFromTrack: lazy<(project: PProject, track: PTrack | null, anchor: Element) => unknown>(() => projectHelpers().launchFromTrack),
  // The sidebar's list, drawers and menus (views/projects, R20a)
  renderProjectList: lazy<() => void>(() => renderProjectList),
  refreshProjectDrawer: lazy<(projectId: string) => void>(() => refreshProjectDrawer),
  refreshProjectDrawers: lazy<() => void>(() => refreshProjectDrawers),
  setSessionGroupMode: lazy<(mode: string) => void>(() => setSessionGroupMode),
  paneGroupMode: lazy<(project: PProject) => string>(() => paneGroupMode),
  groupSessions: lazy<(project: PProject, mode: string) => Array<{ key: string; unlimited?: boolean; sessions: PSession[]; splits?: SplitGroup[] }>>(() => groupSessions),
  sessionsWithoutProject: lazy<() => Array<{ folder: { projectPath: string }; sessions: PSession[]; splits?: SplitGroup[] }>>(() => sessionsWithoutProject),
  trackMenuItems: lazy<(project: PProject, track: PTrack) => unknown>(() => trackMenuItems),
  projectMenuItems: lazy<(project: PProject, options: { fromPage: boolean }) => unknown>(() => projectMenuItems),
  showNewSessionMenu: lazy<(project: PProject, track: PTrack | null, anchor: Element) => unknown>(() => showNewSessionMenu),
  showContextMenu: lazy<(items: unknown, at: MenuAnchor) => unknown>(() => showContextMenu as unknown as (items: unknown, at: MenuAnchor) => unknown),
  // The project flows, the dialogs and the popovers of the page
  attachFolderAsk: lazy<(project: PProject) => unknown>(() => attachFolderAsk),
  detachFolderFlow: lazy<(project: PProject, folder: PFolder) => unknown>(() => projectFlows().detachFolderFlow),
  promptNewTrack: lazy<(project: PProject) => unknown>(() => projectFlows().promptNewTrack),
  openProjectNote: lazy<(project: PProject) => unknown>(() => openProjectNote),
  showTaskPopover: lazy<(project: unknown, anchor: Element) => unknown>(() => showTaskPopover as unknown as (project: unknown, anchor: Element) => unknown),
  showProjectScheduleMenu: lazy<(project: PProject, anchor: Element) => unknown>(() => showProjectScheduleMenu),
  // The tabs of the page (other converted modules and the second half of this one)
  renderNoteWindow: lazy<(project: PProject, body: HTMLElement) => void>(() => renderNoteWindow),
  renderSettings: lazy<(project: PProject, body: HTMLElement) => void>(() => renderSettings),
  renderFilesTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderFilesTab),
  renderPlanTab: lazy<(project: PProject, body: HTMLElement, tab: string) => void>(() => renderPlanTab),
  renderProjectGitWorkspace: lazy<(project: PProject, body: HTMLElement) => void>(() => renderProjectGitWorkspace),
  renderKnowledgeTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderKnowledgeTab),
  renderEnvTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderEnvTab),
  renderFactoryTab: lazy<(project: PProject, body: HTMLElement) => void>(() => renderFactoryTab),
  renderActivityTab: lazy<(project: PProject, body: HTMLElement, onLeave: () => void) => void>(() => renderActivityTab),
  renderSideCards: lazy<(project: PProject, side: HTMLElement) => void>(() => renderSideCards),
  loadProjectFiles: lazy<(project: PProject) => Promise<unknown>>(() => loadProjectFiles),
  fileContent: lazy<(project: PProject, name: string) => string | null>(() => fileContent),
  archivedCounts: lazy<typeof archivedCounts>(() => archivedCounts),
  parsePlan: lazy<(text: string | null) => { phases: unknown[]; done: number }>(() => parsePlan),
  parseTodos: lazy<(text: string | null) => Array<{ done: boolean }>>(() => parseTodos),
  gitGraphRenderCompareView: lazy<(body: HTMLElement, options: { projectId: string; repoPath: string; hashes: unknown[]; labels: unknown[]; subjects: unknown[] }) => void>(() => gitGraphRenderCompareView as unknown as (body: HTMLElement, options: { projectId: string; repoPath: string; hashes: unknown[]; labels: unknown[]; subjects: unknown[] }) => void),
  gitGraphRenderFileWindow: lazy<(body: HTMLElement, projectId: string, file: unknown) => void>(() => gitGraphRenderFileWindow as unknown as (body: HTMLElement, projectId: string, file: unknown) => void),
  renderProjectGitTab: lazy<(project: PProject, body: HTMLElement, opts?: { repoPath?: string | null }) => void>(() => renderProjectGitTab as unknown as (project: PProject, body: HTMLElement, opts?: { repoPath?: string | null }) => void),
  drawWithFilesViewFromMain: lazy<(project: PProject, draw: () => unknown) => void>(() => drawWithFilesViewFromMain),
  setupWindowPin: lazy<(pin: HTMLElement | null) => void>(() => setupWindowPin),
  // The terminals and the page (the app shell, terminal-manager)
  hideAllViewers: lazy<() => void>(() => hideAllViewers),
  fitAndScroll: lazy<(entry: unknown) => void>(() => fitAndScroll as unknown as (entry: unknown) => void),
};

/**
 * Functions the legacy code called behind a `typeof x === 'function'` guard. The guard protected the
 * load order of the classic scripts: every module below is installed by the islands bundle of
 * index.html, which is the only page that runs the project page (the project window and the session
 * window are the same index.html), so each one is always there and these are plain lambdas now. The
 * call sites keep their `maybe.x ? ... : ...` and `maybe.x?.()` shapes: they no longer branch.
 * (The classic test bundles use the double of this module, where a stub can be absent.)
 */
export const maybe = {
  repoWebLinkHtml: (folderPath: string): string => repoWebLinks().repoWebLinkHtml(folderPath),
  bindRepoWebLinks: (root: Element | null): void => repoWebLinks().bindRepoWebLinks(root),
  leaveFilesViewForWindow: (project: PProject): void => leaveFilesViewForWindow(project),
  // sessions-tab.js
  sessionsTabMode: (project: PProject): string => sessionsTabMode(project),
  setSessionsTabMode: (project: PProject, mode: string): void => setSessionsTabMode(project, mode),
  projectHasOpenSessions: (project: PProject): boolean => projectHasOpenSessions(project),
  showProjectCards: (project: PProject): void => showProjectCards(project),
  showProjectChat: (project: PProject): void => showProjectChat(project),
  showProjectTerminal: (project: PProject): void => showProjectTerminal(project),
  syncSessionsBar: (): void => syncSessionsBar(),
  // The Session Overview (views/overview, R18a)
  closeSessionOverview: (reason: string): void => closeSessionOverview(reason),
  overviewProjectScope: (): unknown => overviewProjectScope(),
  isSessionOverviewOpen: (): boolean => isSessionOverviewOpen(),
  // The Git tab
  projectGitView: (project: PProject): string => projectGitView(project),
  applyWorktreeSessionCounts: (project: PProject): void => applyWorktreeSessionCounts(project),
};
