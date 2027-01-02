// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's list reads from the rest of the page: the app shell's state and
// functions, the dialogs, the schedules, the task runner, the session launches... imported from the
// modules that define them, and read when used (never when this module loads). The legacy code
// guarded some with `typeof x === 'function'`; they are always
// there in index.html, the only page with the list, so they are plain calls now.
import { getExpandedSlugs, saveExpandedSlugs } from '../../../app/shell/core';
import { clearUnread, markUnread } from '../../../app/shell/activity';
import { loadProjects } from '../../../app/shell/projects';
import { confirmAndStopSession, dismissSession, isDismissibleSession, pollActiveSessions } from '../../../app/shell/running';
import { leaveOutOfSearch, refreshSidebar } from '../../../app/shell/sidebar-controls';
import { app, attentionSessions, el, openSessions, pendingSessions, responseReadySessions, sessionBusyState, sessionMap, sessionSubagentState } from '../../../app/shell/state';
import { paintSessionMemory, sessionMemoryElement } from '../../../app/shell/status-bar';
import { forgetTerminalHistory } from '../../../terminal/terminal-manager';
import { showContextMenu } from '../../../ui/context-menu';
import { showContinueDialog, showResumeSessionDialog } from '../../dialogs/dialogs';
import { showNewSessionPopover } from '../../dialogs/new-session-popover';
import { forkSession } from '../../dialogs/session-launch';
import { settingsMain } from '../../settings/SettingsPanel';
import { selectSession } from '../../stopped-session/stopped-session';
import { showMovePopover } from '../../project-page/move-popover';
import { projectHelpers, projectsUiIfAny } from '../../projects/helpers-island';
import { groupAllSessions } from '../../projects/drawers-model';
import { showFolderScheduleMenu } from '../../schedules/schedule-menus';
import { decorateScheduleButton, scheduleChipHtml, schedulesForFolder } from '../../schedules/schedules-model';
import { createProjectTaskButton, showTaskPopover } from '../../task-runner/task-runner';
import { showJsonlViewer } from '../../transcript/viewer';
import { withReveal } from '../reveal';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import type { SessionListPrefs } from '../session-list';

/** Another module's function or the shell's state, with this list's view of its types (the overload says so). */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- this is the view's one cast: T is what the caller says the value is, where the shell's types and the list's say it differently
function as<T>(value: unknown): T;
function as(value: unknown): unknown {
  return value;
}

interface MenuItem {
  label?: string;
  onClick?: () => unknown;
  [key: string]: unknown;
}

/** The project helpers this list hands on as they are: none of them uses `this`. */
type DetachedHelpers = Record<'projectRootLabel' | 'projectFolderMode' | 'projectForSession' | 'launchMenuItems', (...args: never[]) => unknown>;
const helpers = (): DetachedHelpers => projectHelpers();

/** The groups of sessions, in the order of their headings. */
export type SessionGrouping = (sessions: SidebarSession[]) => { title: string; sessions: { sessionId: string }[] }[];

interface TrackOwner {
  tracks?: { id: string; name: string }[];
}

/** The project of a session and the track it is in, if it is in one. */
function placeOf(session: SidebarSession): { project: TrackOwner | undefined; track: { id: string; name: string } | undefined } {
  const project = as<{ project?: TrackOwner } | null | undefined>(helpers().projectForSession(as(session)))?.project;
  const id = as<{ trackId?: string | null }>(session).trackId;
  return { project, track: project?.tracks?.find((track) => track.id === id) };
}

/** The name of the track a session is in, “General” for none. */
const trackName = (session: SidebarSession): string => placeOf(session).track?.name ?? 'General';

/** What the list asks of the page. */
export const env = {
  // ---- state ----
  get activePtyIds(): Set<string> {
    return app.activePtyIds;
  },
  get pendingSessions(): Map<string, { exited?: boolean }> {
    return as(pendingSessions);
  },
  get attentionSessions(): Set<string> {
    return attentionSessions;
  },
  get responseReadySessions(): Set<string> {
    return responseReadySessions;
  },
  get sessionBusyState(): Map<string, boolean> {
    return sessionBusyState;
  },
  get sessionSubagentState(): Map<string, boolean> | undefined {
    return sessionSubagentState;
  },
  get sessionMap(): Map<string, SidebarSession> {
    return as(sessionMap());
  },
  get openSessions(): Map<string, { closed?: boolean; terminal: { focus(): void } }> {
    return as(openSessions);
  },
  get activeSessionId(): string | null {
    return app.activeSessionId;
  },
  get searchMatchIds(): Set<string> | null {
    return app.searchMatchIds;
  },
  get sessionListPrefs(): SessionListPrefs {
    return as(app.sessionListPrefs);
  },
  get visibleSessionCount(): number {
    return app.visibleSessionCount;
  },
  get sessionMaxAgeDays(): number {
    return app.sessionMaxAgeDays;
  },
  get hideSidebarMessageCount(): boolean {
    return app.hideSidebarMessageCount;
  },
  get cachedProjects(): SidebarFolder[] {
    return as(app.cachedProjects);
  },
  get cachedAllProjects(): SidebarFolder[] {
    return as(app.cachedAllProjects);
  },
  get sidebarContent(): HTMLElement {
    return el('sidebarContent');
  },
  /** The shell's `sortedOrder` (app.sortedOrder; an app.js `let`, assigned as sidebar.js did). */
  get sortedOrder(): OrderEntry[] {
    return as(app.sortedOrder);
  },
  set sortedOrder(value: OrderEntry[]) {
    app.sortedOrder = as(value);
  },

  // ---- The app shell (app/shell/): slug state, the sidebar's refresh, unread marks, polling ----
  /** The grouping chosen beside the search field. In a list of folders or of agents, the time is what they show by themselves. */
  grouping: (kind: 'folder' | 'worktree' | 'agent' | 'flat'): SessionGrouping | null => {
    const mode = projectsUiIfAny()?.groupMode;
    if (!mode || (kind !== 'flat' && mode === 'time')) return null;
    return (sessions) => groupAllSessions(as(sessions), mode, as(trackName));
  },
  getExpandedSlugs: (): Set<string> => getExpandedSlugs(),
  saveExpandedSlugs: (): void => saveExpandedSlugs(),
  refreshSidebar: (options?: { resort?: boolean; reason?: string }): void => refreshSidebar(options),
  leaveOutOfSearch: (ids: { sessionId?: string; projectId?: string }): void => leaveOutOfSearch(ids),
  markUnread: (sessionId: string): void => markUnread(sessionId),
  clearUnread: (sessionId: string): void => clearUnread(sessionId),
  loadProjects: (): unknown => loadProjects(),
  pollActiveSessions: (): unknown => pollActiveSessions(),
  sessionMemoryElement: (sessionId: string): HTMLElement => sessionMemoryElement(sessionId),
  paintSessionMemory: (element: HTMLElement): void => paintSessionMemory(element),
  forgetTerminalHistory: (sessionId: string): void => forgetTerminalHistory(sessionId),

  // ---- the dialogs, viewers and menus a row opens ----
  // The owner's chain: a project window wraps it to relay to the main window (wrapSelectSession).
  selectSession: (session: SidebarSession): unknown => selectSession(as(session)),
  confirmAndStopSession: (sessionId: string): unknown => confirmAndStopSession(sessionId),
  showNewSessionPopover: (project: SidebarFolder, anchor: Element): unknown => showNewSessionPopover(as(project), as(anchor)),
  showTaskPopover: (project: SidebarFolder, anchor: Element): unknown => showTaskPopover(as(project), as(anchor)),
  showFolderScheduleMenu: (projectPath: string, anchor: Element): unknown => showFolderScheduleMenu(projectPath, anchor),
  // Made by the Settings controller (views/settings), with the sidebar's reveal; none outside the main window.
  openSettingsViewer: (kind: string, projectPath: string): unknown => {
    const settings = settingsMain();
    if (!settings) throw new ReferenceError('openSettingsViewer is not defined');
    return settings.openSettingsViewer(kind, projectPath);
  },
  showResumeSessionDialog: (session: SidebarSession): unknown => showResumeSessionDialog(as(session)),
  // An opener: from the detached sidebar, the main window comes forward first (as the page's global did).
  showJsonlViewer: (session: SidebarSession): unknown => withReveal('showJsonlViewer', as<(s: SidebarSession) => unknown>(showJsonlViewer))(session),
  showMovePopover: (session: SidebarSession, anchor: Element): unknown => showMovePopover(as(session), anchor),
  forkSession: (session: SidebarSession, project: SidebarFolder): unknown => withReveal('forkSession', as<(s: SidebarSession, p: SidebarFolder) => unknown>(forkSession))(session, project),
  showContinueDialog: (session: SidebarSession, agentId?: string): unknown => withReveal('showContinueDialog', showContinueDialog)(session.sessionId, undefined, agentId),
  dismissSession: (sessionId: string): unknown => dismissSession(sessionId),
  showContextMenu: (items: MenuItem[], at: { anchor: Element }): unknown => showContextMenu(items, at),
  createProjectTaskButton: (project: SidebarFolder, worktree?: boolean): HTMLElement | null => createProjectTaskButton(as(project), worktree),
  decorateScheduleButton: (button: HTMLElement, schedules: unknown[]): void => decorateScheduleButton(button, as(schedules)),
  schedulesForFolder: (projectPath: string): unknown[] => schedulesForFolder(projectPath),
  currentLaunchIndex: (): unknown => projectHelpers().currentLaunchIndex(),

  // ---- what the legacy code guarded with typeof x === 'function': always there in index.html, a test's page may lack them ----
  get projectRootLabel() {
    return as<((projectPath: string) => string | null) | undefined>(helpers().projectRootLabel);
  },
  get projectFolderMode() {
    return as<((projectPath: string) => string | null) | undefined>(helpers().projectFolderMode);
  },
  get projectForSession() {
    return as<((session: SidebarSession) => { project?: { name: string } } | null | undefined) | undefined>(helpers().projectForSession);
  },
  /** The tag of the session's track, in its colours; '' for a session in none. */
  trackTagHtml: (session: SidebarSession): string => {
    const { project, track } = placeOf(session);
    return project && track ? projectHelpers().trackTagHtml(as(project), as(track)) : '';
  },
  /** What the session is doing now, as its row says it. */
  sessionActivity: (session: SidebarSession): string => projectHelpers().sessionActivity(as(session)),
  get isDismissibleSession() {
    return as<((sessionId: string) => boolean) | undefined>(isDismissibleSession);
  },
  get scheduleChipHtml() {
    return as<((session: SidebarSession, options?: { compact?: boolean }) => string) | undefined>(scheduleChipHtml);
  },
  get launchChipHtml() {
    return as<((session: SidebarSession, index: unknown) => string) | undefined>(projectHelpers().launchChipHtml);
  },
  get launchMenuItems() {
    return as<(session: SidebarSession, index: unknown, select: unknown) => MenuItem[]>(helpers().launchMenuItems);
  },
};

export type { MenuItem };
