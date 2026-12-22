// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session is in Chat mode in this window: open here (not in a window
// of its own), with an agent, and its project's Sessions tab set to Chat.
import { openSessions, sessionMap } from '../../app/shell/state';
import { projectHelpers } from '../projects/helpers-island';
import { sessionsTabMode } from '../sessions-tab/sessions-tab';

export function isInChatMode(sessionId: string): boolean {
  const entry = openSessions.get(sessionId);
  if (!entry || entry.closed || entry.shadow) return false;
  const session = sessionMap().get(sessionId) || entry.session;
  if (session.type === 'terminal') return false;
  const project = projectHelpers().projectForSession(session)?.project;
  return !!project && sessionsTabMode(project) === 'chat';
}
