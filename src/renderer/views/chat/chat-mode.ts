// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session is in Chat mode in this window: open here (not in a window
// of its own), with an agent, and its project's Sessions tab set to Chat. It may
// not be on screen: showChat brings it there.
import { openSessions, sessionMap } from '../../app/shell/state';
import { projectHelpers } from '../projects/helpers-island';
import { focusChatField } from './chat-insert';
import { sessionsTabMode, sessionsTabUnavailable, showProjectChat, showProjectTerminal } from '../sessions-tab/sessions-tab';

/** The project of a session that can have a Chat here. */
function chatProject(sessionId: string) {
  const entry = openSessions.get(sessionId);
  if (!entry || entry.closed || entry.shadow) return null;
  const session = sessionMap().get(sessionId) || entry.session;
  return session.type === 'terminal' ? null : (projectHelpers().projectForSession(session)?.project ?? null);
}

export function isInChatMode(sessionId: string): boolean {
  const project = chatProject(sessionId);
  return !!project && sessionsTabMode(project) === 'chat';
}

export function showChat(sessionId: string): void {
  showProjectChat(chatProject(sessionId), sessionId);
}

/** Whether Chat and Terminal can be switched for the session: a window with a Sessions tab, and a session with an agent. */
export function canSwitchChat(sessionId: string): boolean {
  return !sessionsTabUnavailable() && !!chatProject(sessionId);
}

/** From the session's Chat to its terminal, and back. */
export function switchChatAndTerminal(sessionId: string): void {
  if (!canSwitchChat(sessionId)) return;
  if (isInChatMode(sessionId)) {
    showProjectTerminal(chatProject(sessionId), sessionId);
    return;
  }
  showChat(sessionId);
  // Showing the session focused its terminal, which is now hidden behind the chat.
  focusChatField(sessionId);
}
