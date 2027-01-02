// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar's project list, drawers, order dragging and menus (legacy projects-view.js,
// "Sidebar: the project list" ... "Menus") read from the other classic scripts: state of the app shell
// and functions of the other scripts, which they use by bare name. The code reads them through
// `E`, which looks each one up when it is used (never at module load: the scripts that define
// them run after the islands bundle). The page's environment is list-page-env.ts (the default environment reads it); the golden tests
// give a stand-in (a World, testing/golden/r20a/list-world.ts) with `setListEnv`.
import type { ListSearch } from '../../../../shared/src/list-search';
import type { ShownSearch } from '../../app/shell/sidebar-search';
import type { ComponentType, ReactNode } from 'react';
import type { OtherCli } from '../../../../shared/src/other-cli';
import { lateBound } from '../../state/late-bound';
import type { MenuEntry, MenuItem, MenuPosition } from '../../ui/menu-model';
import type { SplitLayout } from './split-groups';
import type { LaunchGroup, LaunchIndex, LaunchTarget, PProject, PSession, PTrack, ProjectTree, ProjectsUi, TaskEntry } from './types';

/** A folder of the Sessions tab's list: the sessions that run in it. */
export interface SessionFolder {
  projectPath: string;
  sessions: PSession[];
  [key: string]: unknown;
}

/** Where a launch goes, as the launchers take it: a folder, and the project and track it is filed in, when known. */
export interface LaunchPlace {
  projectPath: string;
  projectId?: string | null;
  trackId?: string | null;
  /** What a terminal started there runs, when not the user's shell: a CLI the user added. */
  otherCli?: OtherCli;
}

/** What buildSessionRow takes as its project: a project, or the stand-in of the sessions outside every project. */
export interface SessionRowProject {
  id: string | null;
  tracks?: PTrack[];
  sessions: PSession[];
  [key: string]: unknown;
}

export interface SessionRowOptions {
  showTrack?: boolean | undefined;
  className?: string | undefined;
  hoverPreview?: boolean;
}

/** The session row as a React component (helpers' SessionRow): what buildSessionRow builds, in the list's tree. */
export interface SessionRowProps extends SessionRowOptions {
  project: SessionRowProject;
  session: PSession;
  /** Classes after the row's own (the drag marks). */
  extraClass?: string | undefined;
  /** Attributes and handlers after the row's own (id, data-project-id, the drag ones); a click or context menu handler here replaces the row's. */
  rowProps?: Record<string, unknown>;
  /** Without the archive (or dismiss) button: a search result has its own X in its place. */
  noArchive?: boolean;
  /** Elements after the row's own. */
  children?: ReactNode;
  /** Its parts as its parent drew them; a change of the sessions' states patches only its dot and star (the track cards' rows). */
  statusPatch?: boolean;
}

/** The "Archived · N" section (helpers' ArchivedSection): what buildArchivedSection builds. */
export interface ArchivedSectionProps {
  project: PProject;
  sessions: PSession[];
  sectionKey: string;
  options: { showTrack: boolean; rowClass: string };
}

export interface SessionRowViews {
  SessionRow: ComponentType<SessionRowProps>;
  ArchivedSection: ComponentType<ArchivedSectionProps>;
}

let rowViews: SessionRowViews | null = null;
/** The page's session row components (installProjectHelpers gives them). */
export function setSessionRowViews(views: SessionRowViews): void {
  rowViews = views;
}
/** The page's session row components; a ReferenceError before installProjectHelpers ran. */
export function sessionRowViews(): SessionRowViews {
  if (!rowViews) throw new ReferenceError('the session row components are not installed');
  return rowViews;
}

export interface RunningWork {
  sessions: PSession[];
  tasks: NonNullable<TaskEntry['tasks']>;
  busy?: PSession[];
}

export interface SearchResult {
  project: PProject;
  sessions: PSession[];
}

export interface PromptOptions {
  title: string;
  label?: string;
  placeholder?: string;
  value?: string;
}

export type MenuItems = MenuEntry[];

export interface ListEnv {
  // State: globals of the app shell, projects-view.js and the page, read when used.
  readonly projectsContent: HTMLElement | null;
  /** Null in a page without it. */
  readonly projectViewer: HTMLElement | null;
  /** Absent in a window without the terminal header. */
  readonly terminalHeader: HTMLElement | undefined;
  /** The search whose results the list shows. */
  shownSearch(): ShownSearch;
  readonly searchMatchIds: Set<string> | null;
  readonly searchExcluded: { sessions: Set<string>; projects: Set<string> };
  readonly cachedProjectTree: ProjectTree | null | undefined;
  readonly cachedProjectTreeAll: ProjectTree | null | undefined;
  readonly cachedProjects: SessionFolder[] | undefined;
  readonly cachedAllProjects: SessionFolder[] | undefined;
  readonly showArchived: boolean;
  readonly visibleSessionCount: number;
  readonly sessionMaxAgeDays: number;
  readonly activeSessionId: string | null;
  readonly sessionMap: Map<string, PSession>;
  /** Absent before the app shell starts. */
  readonly responseReadySessions: Set<string> | undefined;
  readonly projectsUi: ProjectsUi;
  readonly PROJECT_WINDOW_TAB_LABELS: Record<string, string>;
  /** The app theme's painter: absent without a theme script. */
  readonly AppTheme: { paint(element: Element): void } | undefined;
  /** The session row and the archived section, as React components. */
  readonly SessionRow: ComponentType<SessionRowProps>;
  readonly ArchivedSection: ComponentType<ArchivedSectionProps>;
  // Functions of the other scripts, called by name when used.
  projectSessionsAll: (project: SessionRowProject) => PSession[];
  sessionEventTime(session: PSession): number;
  sessionState(session: PSession): string;
  fileContent(project: PProject, name: string): string | null;
  /** What the archive of its plan holds, which the two files leave out. */
  archivedCounts(project: PProject): { phases: number; phasesDone: number; todos: number; todosDone: number };
  groupState(sessions: PSession[]): string;
  runningTasksFor(project: PProject): number;
  findTreeProject(id: string): PProject | null | undefined;
  starIconSvg(filled: boolean, size?: number): string;
  markButtonHtml(project: PProject, size?: number): string;
  stateDot(state: string, extraClass?: string): string;
  projectDotState(project: PProject): string;
  isSessionRunning: (sessionId: string) => boolean;
  buildSessionRow(project: SessionRowProject, session: PSession, options?: SessionRowOptions): HTMLElement;
  buildArchivedSection(project: PProject, sessions: PSession[], key: string, options: { showTrack: boolean; rowClass: string }): HTMLElement;
  archivedSessionsOf(project: PProject, trackKey?: string | null): PSession[];
  currentProjectTree(): ProjectTree | null | undefined;
  projectSearchResults(
    projects: PProject[],
    options: {
      query: string;
      options: ListSearch;
      matchIds: Set<string>;
      excludedProjects: Set<string>;
      excludedSessions: Set<string>;
      sessionsOf: (project: PProject) => PSession[];
      isRunning: (sessionId: string) => boolean;
    },
  ): SearchResult[];
  loadProjects(): unknown;
  loadProjectFiles(project: PProject, options: { names: string[] }): Promise<unknown>;
  projectSnoozedKey(projects: PProject[]): string;
  armProjectWakeTimer(projects: PProject[]): unknown;
  isProjectSnoozed: (project: PProject) => boolean;
  showNewProjectDialog(): unknown;
  leaveOutOfSearch(target: { sessionId?: string; projectId?: string }): unknown;
  chooseProjectIcon(project: PProject): unknown;
  showNewSessionPopover(folder: SessionFolder | LaunchPlace, anchor: Element): unknown;
  selectSession: (session: PSession) => unknown;
  saveProjectsUi(): void;
  projectForSession(session: PSession): { project: PProject; byCwd?: boolean } | null | undefined;
  selectedProject(): PProject | null | undefined;
  setActiveSession(sessionId: string | null): unknown;
  updateProjectStatusDots(): unknown;
  setProjectTab(projectOrId: string | PProject, tab: string): unknown;
  rememberProjectOverview(projectOrId: string | PProject): unknown;
  showRememberedProjectView(): unknown;
  /** nav-back.js: the mouse's back button. Absent in a window without it. */
  readonly noteScreen: (() => unknown) | undefined;
  trackColors(project: PProject, track: PTrack | null): { fg: string };
  launchFromTrack(project: PProject, track: PTrack | null, anchor: Element | null): unknown;
  launchTargetFor(project: PProject, track?: PTrack | null): LaunchTarget;
  currentLaunchIndex(): LaunchIndex;
  launchGroupOf(session: PSession, index: LaunchIndex): LaunchGroup;
  /** session-launches.js and session-split.js: absent in a window without them. */
  readonly launchMenuItems: ((session: PSession, index: LaunchIndex, open: (session: PSession) => unknown) => MenuItem[]) | undefined;
  readonly splitMenuItems: ((session: PSession) => MenuItem[]) | undefined;
  /** The layouts of the sessions split in this window's page; absent in a window without splits. */
  readonly splitLayouts: (() => SplitLayout[]) | undefined;
  launchTerminalSession(target: LaunchPlace): unknown;
  resolveDefaultSessionOptions(target: LaunchPlace): Promise<Record<string, unknown>>;
  launchNewSession(target: LaunchPlace, options: Record<string, unknown>): unknown;
  showNewSessionDialog(target: LaunchTarget, cli: string, options?: { agentId?: string }): unknown;
  openProjectTabWindow(project: PProject, tab: string): unknown;
  promptNewTrack(project: PProject): unknown;
  showSquadDialog(project: PProject): unknown;
  openProjectNote(project: PProject): unknown;
  renameProjectFlow(project: PProject): unknown;
  showScheduleDialog(options: { projectId: string; trackId: string | null; project: PProject }): unknown;
  snoozeMenuItems(project: PProject): MenuItem[];
  stopAllInProject(project: PProject): unknown;
  toggleProjectDone(project: PProject): unknown;
  removeProjectFlow(project: PProject): unknown;
  runningWorkInProject(project: PProject): RunningWork;
  anyRunningWork(work: RunningWork): boolean;
  sessionsOfTrack(project: PProject, trackKey: string): PSession[];
  openSession(session: PSession): unknown;
  showTrackInDrawer(project: PProject, trackKey: string): unknown;
  renameTrackFlow(project: PProject, track: PTrack): unknown;
  toggleTrackDone(project: PProject, track: PTrack, patch: (fields: Record<string, unknown>) => Promise<void>): unknown;
  deleteTrackFlow(project: PProject, track: PTrack): unknown;
  pathBasename(path: string): string;
  isPathInside(child: string, root: string): boolean;
  sessionTitle(session: PSession): string;
  persistTerminalSession(session: PSession): unknown;
  confirmAndStopSession(sessionId: string): unknown;
  showResumeSessionDialog(session: PSession): unknown;
  forkSession(session: PSession, target: { projectPath: string | undefined; projectId?: string | null; trackId?: string | null }): unknown;
  clearUnread(sessionId: string): unknown;
  markUnread(sessionId: string): unknown;
  refreshSidebar(): unknown;
  showJsonlViewer(session: PSession): unknown;
  showContinueDialog(sessionId: string, cli?: string, agentId?: string): unknown;
  toggleSessionStar(session: PSession): unknown;
  renameSessionFlow(session: PSession): unknown;
  isDismissibleSession(sessionId: string): boolean;
  dismissSession(sessionId: string): unknown;
  toggleArchiveSession(session: PSession): unknown;
  attachFolderFlow(project: PProject, mode: string, folder: string): unknown;
  showContextMenu(items: MenuItems, position?: MenuPosition | null): unknown;
  showPromptDialog(options: PromptOptions): Promise<string | null | undefined>;
}

let pageEnv: ListEnv | null = null;

/** The page's environment (list-page-env.ts made of the modules that define each name; installProjectList gives it). */
export function setPageListEnv(env: ListEnv): void {
  pageEnv = env;
}

/** The page's environment, looked up when used. A page that has not installed the list has none. */
const pageListEnvProxy: ListEnv = lateBound<ListEnv>(() => {
  if (!pageEnv) throw new ReferenceError('the project list is not installed');
  return pageEnv;
});

let current: ListEnv = pageListEnvProxy;

/** Gives the code another environment (the tests'); returns the one it replaces. */
export function setListEnv(env: ListEnv): ListEnv {
  const before = current;
  current = env;
  return before;
}

/** The environment in use, looked up on every access. */
export const E: ListEnv = lateBound(() => current);

type Fn = (...args: never[]) => unknown;

let standIns: ((name: string) => Fn | undefined) | null = null;

/**
 * A test seam: the functions of these sections call each other by their page names (`standIn(name, fn)`),
 * and a test that stubs one of them (testing/project-list-vm.js gives its context's) gets its stand-in.
 * On the page there is none: the call is `fn`. Returns the lookup it replaces.
 */
export function setStandIns(lookup: ((name: string) => Fn | undefined) | null): ((name: string) => Fn | undefined) | null {
  const before = standIns;
  standIns = lookup;
  return before;
}

/**
 * `fn`, a function of these sections known by its page name, or the stand-in a test gave for that name: a
 * stand-in takes the function's place, and so its shape (which the overload says).
 */
export function standIn<F extends Fn>(name: string, fn: F): F;
export function standIn(name: string, fn: Fn): Fn {
  return standIns?.(name) ?? fn;
}
