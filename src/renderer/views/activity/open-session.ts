// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the tab sends the user to a session: its conversation in the message viewer (what "View messages" opens), and the session
// the review started, shown the way a session picked in a list is.
import { openSessions, sessionMap } from '../../app/shell/state';
import { showSession } from '../../terminal/terminal-manager';
import { selectSession } from '../stopped-session/stopped-session';
import { showJsonlViewer } from '../transcript/viewer';

/** How long a started session is waited for in the app's list, and how often it is looked for. */
export const WAIT_TRIES = 8;
export const WAIT_MS = 400;

/** The transcript of a session in the message viewer; `title` names it when the app does not know the session (an old one). */
export function openConversation(sessionId: string, title: string): void {
  void showJsonlViewer(sessionMap().get(sessionId) ?? { sessionId, name: title });
}

/** The session a review started: shown when it is open, picked when the list has it, looked for a little while when it does not yet. */
export function openStartedSession(sessionId: string, tries = WAIT_TRIES): void {
  const session = sessionMap().get(sessionId);
  if (openSessions.has(sessionId)) showSession(sessionId);
  else if (session) void selectSession(session);
  else if (tries > 1) setTimeout(() => openStartedSession(sessionId, tries - 1), WAIT_MS);
}
