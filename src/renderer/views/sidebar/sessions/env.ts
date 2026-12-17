// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions tab's list reads from the rest of the page: the app shell's state and
// functions, the dialogs, the schedules, the task runner, the session launches... imported from the
// modules that define them, and read when used (never when this module loads: modules import each
// other in a cycle). The legacy code guarded some with `typeof x === 'function'`; they are always
// there in index.html, the only page with the list, so they are plain calls now.
import { getExpandedSlugs, saveExpandedSlugs } from '../../../app/shell/core';
import { clearUnread, markUnread } from '../../../app/shell/activity';
import { loadProjects } from '../../../app/shell/projects';
import { confirmAndStopSession, dismissSession, isDismissibleSession, pollActiveSessions } from '../../../app/shell/running';
import { leaveOutOfSearch, refreshSidebar } from '../../../app/shell/sidebar-controls';
import {
  app, attentionSessions, el, openSessions, pendingSessions, responseReadySessions, sessionBusyState, sessionMap,
  sessionSubagentState,
} from '../../../app/shell/state';
import { paintSessionMemory, sessionMemoryElement } from '../../../app/shell/status-bar';
import { forgetTerminalHistory } from '../../../terminal/terminal-manager';
import { showContextMenu } from '../../../ui/context-menu';
import type { MenuEntry } from '../../../ui/menu-model';
import { showResumeSessionDialog } from '../../dialogs/dialogs';
import { showNewSessionPopover } from '../../dialogs/new-session-popover';
import { forkSession } from '../../dialogs/session-launch';
import { settingsMain } from '../../settings/SettingsPanel';
import { selectSession } from '../../stopped-session/stopped-session';
import { showMovePopover } from '../../project-page/move-popover';
import { projectHelpers } from '../../projects/helpers-island';
import { decorateScheduleButton, scheduleChipHtml, schedulesForFolder, showFolderScheduleMenu } from '../../schedules/schedules-model';
import { createProjectTaskButton, showTaskPopover } from '../../task-runner/task-runner';
import { showJsonlViewer } from '../../transcript/viewer';
import { withReveal } from '../reveal';
import type { OrderEntry, SidebarFolder, SidebarSession } from '../types';
import type { SessionListPrefs } from '../session-list';

type AnyFn = (...args: never[]) => unknown;
/** Another module's function, with this list's view of its types. */
const as = <F extends AnyFn>(fn: unknown): F => fn as F;

interface MenuItem {
  label?: string;
  onClick?: () => unknown;
  [key: string]: unknown;
}

/** What the list asks of the page. */
export const env = {
  // ---- state ----
  get activePtyIds(): Set<string> { return app.activePtyIds; },
  get pendingSessions(): Map<string, { exited?: boolean }> { return pendingSessions as unknown as Map<string, { exited?: boolean }>; },
  get attentionSessions(): Set<string> { return attentionSessions; },
  get responseReadySessions(): Set<string> { return responseReadySessions; },
  get sessionBusyState(): Map<string, boolean> { return sessionBusyState; },
  get sessionSubagentState(): Map<string, boolean> | undefined { return sessionSubagentState; },
  get sessionMap(): Map<string, SidebarSession> { return sessionMap() as unknown as Map<string, SidebarSession>; },
  get openSessions(): Map<string, { closed?: boolean; terminal: { focus(): void } }> { return openSessions as unknown as Map<string, { closed?: boolean; terminal: { focus(): void } }>; },
  get activeSessionId(): string | null { return app.activeSessionId; },
  get searchMatchIds(): Set<string> | null { return app.searchMatchIds; },
  get sessionListPrefs(): SessionListPrefs { return app.sessionListPrefs as unknown as SessionListPrefs; },
  get visibleSessionCount(): number { return app.visibleSessionCount; },
  get sessionMaxAgeDays(): number { return app.sessionMaxAgeDays; },
  get cachedProjects(): SidebarFolder[] { return app.cachedProjects as unknown as SidebarFolder[]; },
  get cachedAllProjects(): SidebarFolder[] { return app.cachedAllProjects as unknown as SidebarFolder[]; },
  get sidebarContent(): HTMLElement { return el('sidebarContent'); },
  /** The shell's `sortedOrder` (app.sortedOrder; an app.js `let`, assigned as sidebar.js did). */
  get sortedOrder(): OrderEntry[] { return app.sortedOrder as unknown as OrderEntry[]; },
  set sortedOrder(value: OrderEntry[]) { app.sortedOrder = value as unknown as typeof app.sortedOrder; },

  // ---- The app shell (app/shell/): slug state, the sidebar's refresh, unread marks, polling ----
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
  selectSession: (session: SidebarSession): unknown => selectSession(session as never),
  confirmAndStopSession: (sessionId: string): unknown => confirmAndStopSession(sessionId),
  showNewSessionPopover: (project: SidebarFolder, anchor: Element): unknown => showNewSessionPopover(project as never, anchor as never),
  showTaskPopover: (project: SidebarFolder, anchor: Element): unknown => showTaskPopover(project as never, anchor as HTMLElement),
  showFolderScheduleMenu: (projectPath: string, anchor: Element): unknown => showFolderScheduleMenu(projectPath, anchor),
  // Made by the Settings controller (views/settings), with the sidebar's reveal; none outside the main window.
  openSettingsViewer: (kind: string, projectPath: string): unknown => {
    const settings = settingsMain();
    if (!settings) throw new ReferenceError('openSettingsViewer is not defined');
    return settings.openSettingsViewer(kind, projectPath);
  },
  showResumeSessionDialog: (session: SidebarSession): unknown => showResumeSessionDialog(session as never),
  // An opener: from the detached sidebar, the main window comes forward first (as the page's global did).
  showJsonlViewer: (session: SidebarSession): unknown => withReveal('showJsonlViewer', as<(s: SidebarSession) => unknown>(showJsonlViewer))(session),
  showMovePopover: (session: SidebarSession, anchor: Element): unknown => showMovePopover(session as never, anchor),
  forkSession: (session: SidebarSession, project: SidebarFolder): unknown => withReveal('forkSession', as<(s: SidebarSession, p: SidebarFolder) => unknown>(forkSession))(session, project),
  dismissSession: (sessionId: string): unknown => dismissSession(sessionId),
  showContextMenu: (items: MenuItem[], at: { anchor: Element }): unknown => showContextMenu(items as MenuEntry[], at),
  createProjectTaskButton: (project: SidebarFolder, worktree?: boolean): HTMLElement | null => createProjectTaskButton(project as never, worktree),
  decorateScheduleButton: (button: HTMLElement, schedules: unknown[]): void => decorateScheduleButton(button, schedules as never),
  schedulesForFolder: (projectPath: string): unknown[] => schedulesForFolder(projectPath),
  currentLaunchIndex: (): unknown => projectHelpers().currentLaunchIndex(),

  // ---- what the legacy code guarded with typeof x === 'function' (always there in index.html) ----
  get projectRootLabel() { return as<(projectPath: string) => string | null>(projectHelpers().projectRootLabel); },
  get projectFolderMode() { return as<(projectPath: string) => string | null>(projectHelpers().projectFolderMode); },
  get projectForSession() { return as<(session: SidebarSession) => { project?: { name: string } } | null | undefined>(projectHelpers().projectForSession); },
  get isDismissibleSession() { return as<(sessionId: string) => boolean>(isDismissibleSession); },
  get scheduleChipHtml() { return as<(session: SidebarSession, options?: { compact?: boolean }) => string>(scheduleChipHtml); },
  get launchChipHtml() { return as<(session: SidebarSession, index: unknown) => string>(projectHelpers().launchChipHtml); },
  get launchMenuItems() { return as<(session: SidebarSession, index: unknown, select: unknown) => MenuItem[]>(projectHelpers().launchMenuItems); },
};

export type { MenuItem };
