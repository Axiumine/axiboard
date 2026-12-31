// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Test double (R23e) of src/renderer/views/project-page/shell-page.ts as it was before R23: the page's
// functions and state looked up on window by their names when used, so the classic test bundles
// (testing/forward-globals.js REPLACED) and their stubs on window keep working; the real module
// imports them now.
// What the project page shell (R20b, first half) calls and reads of the rest of the page, each
// looked up when it is used (never at module load: the classic scripts that define them run after
// the islands bundle) and typed here, in one place. They are the page globals of app.js,
// sessions-tab.js, task-runner.js and of the other converted modules, which publish theirs as page
// globals (views/projects, views/project-files, views/knowledge...). A call goes to the global as
// it is now, so a wrapper another script installed, or a test's stub, is the one called; a missing
// one throws like a bare call of an undefined name, and an optional one (a script some window does
// not load) is undefined, like the legacy `typeof name === 'function'` guards.
//
// Not declared as globals on purpose: the names would become properties of `window` for every file
// of the renderer's types (the golden drivers assign their own stand-ins there).
type PageFn = (...args: unknown[]) => unknown;
const legacyFn = (name: string): PageFn | undefined => {
  const value: unknown = Reflect.get(window, name);
  return typeof value === 'function' ? unchecked<PageFn>(value) : undefined;
};
import { archivedCounts } from '../../src/renderer/views/project-page/project-files';
import type { PFolder, PProject, PSession, PTrack, ProjectNavigation } from '../../src/renderer/views/projects/types';
import { unchecked } from '../stand-in';

type AnyFn = (...args: never[]) => unknown;

/** A page function, looked up when called. */
export function page<F extends AnyFn>(name: string, ...like: F[]): F; // `like`: never given, the caller states F
export function page(name: string): PageFn {
  return (...args) => {
    const fn = legacyFn(name);
    if (!fn) throw new ReferenceError(`${name} is not defined`);
    return fn(...args);
  };
}

/** A page function some pages do not have: undefined then. */
export function optional<F extends AnyFn>(name: string, ...like: F[]): F | undefined; // `like`: as in page()
export function optional(name: string): PageFn | undefined {
  return legacyFn(name);
}

type MenuAnchor = { anchor: Element } | { x: number; y: number };

// ---- Lexical globals the shell reads (app.js, task-runner.js, the project helpers) ----
declare const projectsContent: HTMLElement | null;
declare const visibleSessionCount: number;
declare const activeTaskView: unknown;
declare const PLAN_TABS: ReadonlySet<string>;

/** The page's lexical state, read when asked for (a missing one throws like a bare read). */
export const state = {
  /** app.js: the Projects tab's list container. */
  projectsContent: (): HTMLElement | null => projectsContent,
  /** app.js: how many sessions a list shows before "+ N more". */
  visibleSessionCount: (): number => visibleSessionCount,
  /** task-runner.js: the task log on screen, or none. */
  activeTaskView: (): unknown => activeTaskView,
  /** The tabs that draw the plan data (Plan, Todos). */
  planTabs: (): ReadonlySet<string> => PLAN_TABS,
};

/** The page's functions, by their global names. */
export const call = {
  // The project helpers (views/projects/helpers)
  selectedProject: page<() => PProject | null | undefined>('selectedProject'),
  findTreeProject: page<(id: string | null | undefined) => PProject | null | undefined>('findTreeProject'),
  projectNavigation: page<(project: PProject) => ProjectNavigation>('projectNavigation'),
  projectTab: page<(project: PProject) => string>('projectTab'),
  setProjectTab: page<(project: PProject, tab: string) => void>('setProjectTab'),
  projectTabSession: page<(project: PProject) => PSession | null>('projectTabSession'),
  rememberProjectOverview: page<(project: PProject) => void>('rememberProjectOverview'),
  rememberProjectSession: page<(project: PProject, sessionId: string) => void>('rememberProjectSession'),
  showTabSession: page<(session: PSession) => void>('showTabSession'),
  projectForSession: page<(session: PSession | null | undefined) => { project: PProject } | null | undefined>('projectForSession'),
  projectSessionsAll: page<(project: PProject) => PSession[]>('projectSessionsAll'),
  archivedSessionsOf: page<(project: PProject, trackKey: string) => PSession[]>('archivedSessionsOf'),
  sessionState: page<(session: PSession) => string>('sessionState'),
  sessionTitle: page<(session: PSession) => string>('sessionTitle'),
  sessionEventTime: page<(session: PSession) => number>('sessionEventTime'),
  sessionTabState: page<(project: PProject) => string>('sessionTabState'),
  groupState: page<(sessions: PSession[]) => string>('groupState'),
  stateDot: page<(state: string, extraClass?: string) => string>('stateDot'),
  markHtml: page<(project: PProject, size?: number, extraClass?: string) => string>('markHtml'),
  projectStatusChip: page<(project: PProject) => string>('projectStatusChip'),
  trackColors: page<(project: PProject, track: PTrack | null) => { fg: string; bg: string }>('trackColors'),
  taskPseudoProject: page<(project: PProject) => { projectPaths: string[] }>('taskPseudoProject'),
  runningTasksFor: page<(project: PProject) => number>('runningTasksFor'),
  scheduleButtonHtml: page<(project: PProject, id: string) => string>('scheduleButtonHtml'),
  updateProjectStatusDots: page<() => void>('updateProjectStatusDots'),
  updateProjectHeaderStatus: page<(project: PProject) => void>('updateProjectHeaderStatus'),
  hideSessionHoverPreview: page<() => void>('hideSessionHoverPreview'),
  buildSessionRow: page<(project: PProject, session: PSession, options?: { showTrack?: boolean; className?: string; hoverPreview?: boolean }) => HTMLElement>('buildSessionRow'),
  saveProjectsUi: page<() => void>('saveProjectsUi'),
  launchFromTrack: page<(project: PProject, track: PTrack | null, anchor: Element) => unknown>('launchFromTrack'),
  // The sidebar's list, drawers and menus (views/projects, R20a)
  renderProjectList: page<() => void>('renderProjectList'),
  refreshProjectDrawer: page<(projectId: string) => void>('refreshProjectDrawer'),
  refreshProjectDrawers: page<() => void>('refreshProjectDrawers'),
  setSessionGroupMode: page<(mode: string) => void>('setSessionGroupMode'),
  paneGroupMode: page<(project: PProject) => string>('paneGroupMode'),
  groupSessions: page<(project: PProject, mode: string) => Array<{ key: string; unlimited?: boolean; sessions: PSession[] }>>('groupSessions'),
  sessionsWithoutProject: page<() => Array<{ folder: { projectPath: string }; sessions: PSession[] }>>('sessionsWithoutProject'),
  trackMenuItems: page<(project: PProject, track: PTrack) => unknown>('trackMenuItems'),
  projectMenuItems: page<(project: PProject, options: { fromPage: boolean }) => unknown>('projectMenuItems'),
  showNewSessionMenu: page<(project: PProject, track: PTrack | null, anchor: Element) => unknown>('showNewSessionMenu'),
  showContextMenu: page<(items: unknown, at: MenuAnchor) => unknown>('showContextMenu'),
  // The project flows, the dialogs and the popovers of the page
  attachFolderAsk: page<(project: PProject) => unknown>('attachFolderAsk'),
  detachFolderFlow: page<(project: PProject, folder: PFolder) => unknown>('detachFolderFlow'),
  promptNewTrack: page<(project: PProject) => unknown>('promptNewTrack'),
  openProjectNote: page<(project: PProject) => unknown>('openProjectNote'),
  showTaskPopover: page<(project: unknown, anchor: Element) => unknown>('showTaskPopover'),
  showProjectScheduleMenu: page<(project: PProject, anchor: Element) => unknown>('showProjectScheduleMenu'),
  // The tabs of the page (other converted modules and the second half of this one)
  renderNoteWindow: page<(project: PProject, body: HTMLElement) => void>('renderNoteWindow'),
  renderSettings: page<(project: PProject, body: HTMLElement) => void>('renderSettings'),
  renderFilesTab: page<(project: PProject, body: HTMLElement) => void>('renderFilesTab'),
  renderPlanTab: page<(project: PProject, body: HTMLElement, tab: string) => void>('renderPlanTab'),
  renderProjectGitWorkspace: page<(project: PProject, body: HTMLElement) => void>('renderProjectGitWorkspace'),
  renderFactoryTab: page<(project: PProject, body: HTMLElement) => void>('renderFactoryTab'),
  renderActivityTab: page<(project: PProject, body: HTMLElement, onLeave: () => void) => void>('renderActivityTab'),
  renderKnowledgeTab: page<(project: PProject, body: HTMLElement) => void>('renderKnowledgeTab'),
  renderEnvTab: page<(project: PProject, body: HTMLElement) => void>('renderEnvTab'),
  loadProjectFiles: page<(project: PProject) => Promise<unknown>>('loadProjectFiles'),
  fileContent: page<(project: PProject, name: string) => string | null>('fileContent'),
  // Never a page global (it came with the plan archive, after the classic scripts): the module's own function.
  archivedCounts,
  parsePlan: page<(text: string | null) => { phases: unknown[]; done: number }>('parsePlan'),
  parseTodos: page<(text: string | null) => Array<{ done: boolean }>>('parseTodos'),
  gitGraphRenderCompareView: page<(body: HTMLElement, options: { projectId: string; repoPath: string; hashes: unknown[]; labels: unknown[]; subjects: unknown[] }) => void>('gitGraphRenderCompareView'),
  gitGraphRenderFileWindow: page<(body: HTMLElement, projectId: string, file: unknown) => void>('gitGraphRenderFileWindow'),
  renderProjectGitTab: page<(project: PProject, body: HTMLElement, opts?: { repoPath?: string | null }) => void>('renderProjectGitTab'),
  drawWithFilesViewFromMain: page<(project: PProject, draw: () => unknown) => void>('drawWithFilesViewFromMain'),
  setupWindowPin: page<(pin: HTMLElement | null) => void>('setupWindowPin'),
  // The terminals and the page (app.js, terminal-manager)
  hideAllViewers: page<() => void>('hideAllViewers'),
  fitAndScroll: page<(entry: unknown) => void>('fitAndScroll'),
};

/** Functions a window may not have (a `typeof x === 'function'` guard in the legacy code): looked up when read, undefined when absent. */
export const maybe = {
  get repoWebLinkHtml() {
    return optional<(folderPath: string) => string>('repoWebLinkHtml');
  },
  get bindRepoWebLinks() {
    return optional<(root: Element | null) => void>('bindRepoWebLinks');
  },
  get leaveFilesViewForWindow() {
    return optional<(project: PProject) => void>('leaveFilesViewForWindow');
  },
  // sessions-tab.js
  get sessionsTabMode() {
    return optional<(project: PProject) => string>('sessionsTabMode');
  },
  get setSessionsTabMode() {
    return optional<(project: PProject, mode: string) => void>('setSessionsTabMode');
  },
  get projectHasOpenSessions() {
    return optional<(project: PProject) => boolean>('projectHasOpenSessions');
  },
  get showProjectCards() {
    return optional<(project: PProject) => void>('showProjectCards');
  },
  get showProjectChat() {
    return optional<(project: PProject) => void>('showProjectChat');
  },
  get showProjectTerminal() {
    return optional<(project: PProject) => void>('showProjectTerminal');
  },
  get syncSessionsBar() {
    return optional<() => void>('syncSessionsBar');
  },
  // The Session Overview (views/overview, R18a)
  get closeSessionOverview() {
    return optional<(reason: string) => void>('closeSessionOverview');
  },
  get overviewProjectScope() {
    return optional<() => unknown>('overviewProjectScope');
  },
  get isSessionOverviewOpen() {
    return optional<() => boolean>('isSessionOverviewOpen');
  },
  // The Git tab
  get projectGitView() {
    return optional<(project: PProject) => string>('projectGitView');
  },
  get applyWorktreeSessionCounts() {
    return optional<(project: PProject) => void>('applyWorktreeSessionCounts');
  },
};
