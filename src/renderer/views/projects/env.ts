// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the project helpers (legacy projects-view.js, the top of the file up to the sidebar's
// project list) read from the rest of the page: state and functions. The helpers are built over
// a HelpersEnv; the page's one is `pageHelpersEnv`, made of the modules that define each name
// (every use is at call time, never at module load: the modules import each other in cycles).
// The tests give a stand-in.
import { noteScreen } from '../../app/nav/nav-back';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, dismissSession, isDismissibleSession, pollActiveSessions } from '../../app/shell/running';
import {
  app, attentionSessions, openSessions, responseReadySessions, sessionBusyState, sessionMap, sessionSubagentState,
  projectWindow, sessionWindow,
} from '../../app/shell/state';
import { paintSessionMemory, sessionMemoryElement } from '../../app/shell/status-bar';
import { sessionEventTime } from '../../app/shell/activity';
import { projectWokeAt } from '../../../../shared/src/snooze';
import { forgetTerminalHistory } from '../../terminal/terminal-manager';
import { PICONS } from '../../ui/icons';
import { showContextMenu } from '../../ui/context-menu';
import { openFileInWindow } from '../files/files-view';
import { refreshProjectViews } from '../project-page/routing';
import { schedulesForProject, scheduleChipHtml } from '../schedules/schedules-model';
import { refreshSessionsBar } from '../sessions-tab/sessions-tab';
import { toggleSessionStar } from '../sidebar/sessions/actions';
import { isSessionRunning, sessionStarColor, starIconSvg } from '../sidebar/sessions/model';
import { currentSidebarBridge } from '../sidebar/two-windows';
import { selectSession, stoppedSessionShown, showStoppedSession } from '../stopped-session/stopped-session';
import { tasksByPath } from '../task-runner/task-runner';
import { renderJsonlText } from '../transcript/text';
import { resolveDefaultSessionOptions } from '../dialogs/session-launch';
import { projectFlows } from '../project-flows/island';
import { projectsUi } from './helpers-island';
import { applyProjectSubline, syncProjectSide } from './list-rows';
import { refreshProjectDrawers } from './drawers-render';
import { renderProjectList } from './list-render';
import { forkSessionInPlace, sessionMenuItems, showNewSessionMenu } from './menus-items';
import type { LaunchesEnv } from './session-launches';
import type { LaunchTarget, PProject, PSession, PTrack, ProjectTree, ProjectsUi, TaskEntry } from './types';
import { launchNewSession as launchNewSessionChain } from '../../app/shell/open-session';
import { showSession as showSessionChain } from '../../terminal/terminal-manager';

export type IconMap = Record<string, (size?: number) => string>;

export interface SidebarBridgeLike {
  bringTo(element: Element, anchor: Element | null | undefined): void;
}

export interface HelpersEnv extends LaunchesEnv {
  // State (the shell's app/shell/state.ts, task-runner.ts and the sidebar bridge, two-windows.ts), read when used.
  readonly cachedProjectTree: ProjectTree | null | undefined;
  readonly cachedProjectTreeAll: ProjectTree | null | undefined;
  readonly showArchived: boolean;
  readonly searchMatchIds: Set<string> | null;
  readonly activeSessionId: string | null;
  readonly activePtyIds: Set<string>;
  /** Absent before the shell's state is there (a test's world). */
  readonly attentionSessions: Set<string> | undefined;
  readonly responseReadySessions: Set<string> | undefined;
  readonly sessionBusyState: Map<string, boolean> | undefined;
  readonly sessionSubagentState: Map<string, boolean> | undefined;
  readonly openSessions: Map<string, { session?: PSession }> | undefined;
  readonly tasksByPath: Map<string, TaskEntry>;
  /** two-windows.ts: the detached sidebar's bridge; null in a project or session window, absent in a test. */
  readonly sidebarBridge: SidebarBridgeLike | null | undefined;
  readonly projectsUi: ProjectsUi;
  readonly PICONS: IconMap;
  // Functions of the other modules, read when used.
  refreshProjectViews(options?: { reason?: string }): unknown;
  /** nav-back.js: the mouse's back button. Absent in a window without it. */
  readonly noteScreen: (() => unknown) | undefined;
  /** stopped-session.js. */
  readonly stoppedSessionShown: ((sessionId: string) => boolean) | undefined;
  showStoppedSession(session: PSession): unknown;
  showSession(sessionId: string): unknown;
  /** schedules.js. */
  readonly schedulesForProject: ((project: PProject) => Array<{ enabled?: boolean }>) | undefined;
  readonly scheduleChipHtml: ((session: PSession) => string) | undefined;
  resolveDefaultSessionOptions(target: LaunchTarget): Promise<Record<string, unknown>>;
  launchNewSession(target: LaunchTarget, options: Record<string, unknown>): unknown;
  showNewSessionMenu(project: PProject, track: PTrack | null, anchor: unknown): unknown;
  isSessionRunning(sessionId: string): boolean;
  sessionEventTime(session: PSession): number;
  projectWokeAt(project: PProject, nowMs: number): unknown;
  syncProjectSide(row: Element, project: PProject, state: string): unknown;
  applyProjectSubline(row: Element, project: PProject): unknown;
  refreshProjectDrawers(): unknown;
  projectSnoozedKey(projects: PProject[]): string;
  renderProjectList(): unknown;
  readonly refreshSessionsBar: (() => unknown) | undefined;
  forgetTerminalHistory(sessionId: string): unknown;
  readonly isDismissibleSession: ((sessionId: string) => boolean) | undefined;
  dismissSession(sessionId: string): unknown;
  confirmAndStopSession(sessionId: string): unknown;
  forkSessionInPlace(session: PSession): unknown;
  toggleSessionStar(session: PSession): unknown;
  sessionStarColor(session: PSession): string;
  starIconSvg(filled: boolean, size: number): string;
  sessionMemoryElement(sessionId: string): HTMLElement;
  paintSessionMemory(element: HTMLElement): unknown;
  selectSession(session: PSession): unknown;
  showContextMenu(items: unknown, position: { x: number; y: number }): unknown;
  sessionMenuItems(session: PSession): unknown;
  /** jsonl-viewer.js. */
  readonly renderJsonlText: ((text: string) => string) | undefined;
  pollActiveSessions(): unknown;
  loadProjects(): unknown;
}

/**
 * The mouse's back button (app/nav/nav-back.ts) exists only in the main window (installNav does not
 * run in a project or a session window): undefined there, as the missing global was.
 */
export function noteScreenOfThisWindow(): (() => unknown) | undefined {
  if (projectWindow() || sessionWindow()) return undefined;
  return noteScreen;
}

/** The page's own state and functions, each from the module that defines it, read when used. */
export const pageHelpersEnv: HelpersEnv = {
  get cachedProjectTree() { return app.cachedProjectTree as unknown as ProjectTree; },
  get cachedProjectTreeAll() { return app.cachedProjectTreeAll as unknown as ProjectTree; },
  get showArchived() { return app.showArchived; },
  get searchMatchIds() { return app.searchMatchIds; },
  get activeSessionId() { return app.activeSessionId; },
  get activePtyIds() { return app.activePtyIds; },
  get attentionSessions() { return attentionSessions; },
  get responseReadySessions() { return responseReadySessions; },
  get sessionBusyState() { return sessionBusyState; },
  get sessionSubagentState() { return sessionSubagentState; },
  get openSessions() { return openSessions as unknown as Map<string, { session?: PSession }>; },
  get tasksByPath() { return tasksByPath as unknown as Map<string, TaskEntry>; },
  // null in a project or session window (no sidebar to detach).
  get sidebarBridge() { return currentSidebarBridge() as unknown as SidebarBridgeLike | null; },
  get projectsUi() { return projectsUi(); },
  get PICONS() { return PICONS as unknown as IconMap; },
  get sessionMap() { return sessionMap() as unknown as Map<string, PSession>; },
  openFileInWindow: (file) => openFileInWindow(file),
  refreshProjectViews: (options) => refreshProjectViews(options),
  get noteScreen() { return noteScreenOfThisWindow(); },
  get stoppedSessionShown() { return stoppedSessionShown; },
  showStoppedSession: (session) => showStoppedSession(session as never),
  // The owners' chains: the project and session windows wrap them (wrapShowSession, wrapLaunchNewSession, wrapSelectSession).
  showSession: (sessionId) => showSessionChain(sessionId),
  get schedulesForProject() { return schedulesForProject as unknown as HelpersEnv['schedulesForProject']; },
  get scheduleChipHtml() { return scheduleChipHtml as unknown as HelpersEnv['scheduleChipHtml']; },
  resolveDefaultSessionOptions: (target) => resolveDefaultSessionOptions(target as never) as Promise<Record<string, unknown>>,
  launchNewSession: (target, options) => launchNewSessionChain(target as never, options as never),
  showNewSessionMenu: (project, track, anchor) => showNewSessionMenu(project, track, anchor as never),
  isSessionRunning: (sessionId) => isSessionRunning(sessionId),
  sessionEventTime: (session) => sessionEventTime(session as never),
  projectWokeAt: (project, nowMs) => projectWokeAt(project as never, nowMs),
  syncProjectSide: (row, project, state) => syncProjectSide(row as never, project, state),
  applyProjectSubline: (row, project) => applyProjectSubline(row as never, project),
  refreshProjectDrawers: () => refreshProjectDrawers(),
  projectSnoozedKey: (projects) => projectFlows().projectSnoozedKey(projects as never),
  renderProjectList: () => renderProjectList(),
  get refreshSessionsBar() { return refreshSessionsBar; },
  forgetTerminalHistory: (sessionId) => { forgetTerminalHistory(sessionId); },
  get isDismissibleSession() { return isDismissibleSession; },
  dismissSession: (sessionId) => dismissSession(sessionId),
  confirmAndStopSession: (sessionId) => confirmAndStopSession(sessionId),
  forkSessionInPlace: (session) => forkSessionInPlace(session),
  toggleSessionStar: (session) => toggleSessionStar(session as never),
  sessionStarColor: (session) => sessionStarColor(session as never),
  starIconSvg: (filled, size) => starIconSvg(filled, size),
  sessionMemoryElement: (sessionId) => sessionMemoryElement(sessionId),
  paintSessionMemory: (element) => paintSessionMemory(element),
  selectSession: (session) => selectSession(session as never),
  showContextMenu: (items, position) => showContextMenu(items as never, position),
  sessionMenuItems: (session) => sessionMenuItems(session),
  get renderJsonlText() { return renderJsonlText; },
  pollActiveSessions: () => pollActiveSessions(),
  loadProjects: () => loadProjects(),
};
