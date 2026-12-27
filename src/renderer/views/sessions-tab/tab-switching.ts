// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Switching what the Sessions tab shows: its Cards, the Terminal or the Chat of one of the project's sessions.
import { app } from '../../app/shell/state';
import type { SessionsTabMode } from './SessionsBar';
import { knownSession } from './tab-sessions';
import type { ProjectOrId, TabProject, TabSession } from './sessions-tab-types';

/** The functions of the tab the switches call, as the calls between them go. */
interface SwitchCalls {
  sessionsTabUnavailable(): boolean;
  setSessionsTabMode(projectOrId: ProjectOrId, mode: string): void;
  projectCardsOpen(projectOrId: ProjectOrId): boolean;
  syncSessionsBar(): void;
  projectOpenSessions(project: TabProject): TabSession[];
  refreshSessionsBar(): void;
  showProjectTerminal(project: TabProject): void;
}

/** What the switches ask of the rest of the page. */
export interface SwitchHost {
  /** Read when used: a test replaces one. */
  readonly own: () => SwitchCalls;
  /** Whether a project's page is around its sessions now. */
  readonly working: () => boolean;
  readonly enterWorking: (project: TabProject) => void;
  /** The viewers give way, the project's page goes around the cards, then they open. */
  readonly openCards: (project: TabProject) => void;
  readonly closeCards: () => void;
  readonly showSession: (sessionId: string) => void;
  readonly remembered: (project: TabProject) => TabSession | null | undefined;
  readonly showOverviewTab: (project: TabProject) => void;
  readonly projectIdOf: (session: TabSession | null | undefined) => string | undefined;
  /** The terminal area shows the chat now. */
  readonly chatShown: () => boolean;
}

/** Cards: the project's page around the overview of its sessions. */
function showCards(host: SwitchHost, project: TabProject | null | undefined): void {
  const own = host.own();
  if (!project || own.sessionsTabUnavailable()) return;
  own.setSessionsTabMode(project, 'cards');
  if (own.projectCardsOpen(project)) {
    // Still open, the page around them gone (another tab of the sidebar took it): it comes back.
    if (!host.working()) {
      host.enterWorking(project);
      own.syncSessionsBar();
    }
    return;
  }
  // Another page (or the overview of every session) gives way; then the page is the project's, working.
  host.openCards(project);
  own.syncSessionsBar();
}

/** A plain terminal session (a shell, no coding agent) has no chat. */
export const isShellSession = (session: TabSession | null | undefined): boolean => session?.type === 'terminal';

/** The session asked for, else the one remembered, else the one in focus, else the first. */
function pickSession(candidates: TabSession[], asked: string | null, remembered: TabSession | null | undefined): TabSession | null {
  return (asked && candidates.find((s) => s.sessionId === asked)) || (candidates.some((s) => s.sessionId === remembered?.sessionId) ? remembered : null) || (candidates.some((s) => s.sessionId === app.activeSessionId) ? candidates.find((s) => s.sessionId === app.activeSessionId) : null) || candidates[0] || null;
}

/**
 * Terminal and Chat show a session the same way: the one asked for, the one
 * the tab remembers, the one in focus or another open session of the project
 * (for Chat, one with an agent first, as a shell has no chat); with none, the
 * project's Overview tab.
 */
function showSessionOf(host: SwitchHost, project: TabProject, mode: Exclude<SessionsTabMode, 'cards'>, sessionId: string | null): void {
  const own = host.own();
  own.setSessionsTabMode(project, mode);
  const open = own.projectOpenSessions(project);
  const remembered = host.remembered(project);
  const candidates = mode === 'chat' ? open.filter((s) => !isShellSession(s)) : open;
  const pick = pickSession(candidates, sessionId, remembered);
  if (own.projectCardsOpen(project)) host.closeCards();
  // The chat view goes before the session is shown: its terminal is fitted (and its layout drawn) on screen.
  if (mode === 'terminal' && host.chatShown()) own.refreshSessionsBar();
  if (pick) {
    host.showSession(pick.sessionId);
    // The chain of showSession reaches the bar (onSessionShown, enterWorking); the chat does not depend on it.
    if (mode === 'chat') own.refreshSessionsBar();
    return;
  }
  if (mode === 'chat') own.setSessionsTabMode(project, 'terminal');
  host.showOverviewTab(project);
}

/**
 * The Overview's way out of a project's Cards (Show in Split, a double click, a
 * session shown from elsewhere): the cards close and `sessionId` shows as the
 * Terminal would. A session of another project opens in its own page, and this one
 * keeps its Cards for later.
 */
function leaveCards(host: SwitchHost, projectId: string | null, sessionId: string | null): void {
  const own = host.own();
  const session = sessionId ? knownSession(sessionId) : null;
  const owner = sessionId ? host.projectIdOf(session) : undefined;
  const ours = !sessionId || (owner !== undefined && owner === projectId);
  if (ours) own.setSessionsTabMode(projectId, 'terminal');
  host.closeCards();
  if (sessionId) {
    host.showSession(sessionId);
    return;
  }
  const tree = app.cachedProjectTree as { projects?: TabProject[] } | null | undefined;
  const project = (tree?.projects || []).find((p) => p.id === projectId);
  if (project) own.showProjectTerminal(project);
}

export function tabSwitching(host: SwitchHost) {
  return {
    showProjectCards: (project: TabProject | null | undefined): void => showCards(host, project),
    /**
     * Terminal: the session the tab remembers, or another open session of the
     * project; with none, the project's Overview tab.
     */
    showProjectTerminal: (project: TabProject | null | undefined, sessionId: string | null = null): void => {
      if (project) showSessionOf(host, project, 'terminal', sessionId);
    },
    /**
     * Chat: the chat of the session the tab remembers, or of another open session
     * of the project that has an agent. The terminals stay alive behind it.
     */
    showProjectChat: (project: TabProject | null | undefined, sessionId: string | null = null): void => {
      if (!project || host.own().sessionsTabUnavailable()) return;
      showSessionOf(host, project, 'chat', sessionId);
    },
    leaveProjectCards: (projectId: string | null, sessionId: string | null): void => leaveCards(host, projectId, sessionId),
  };
}
