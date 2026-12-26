// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the tab sends the user to a session: its conversation in the message viewer (what "View messages" opens), and the session
// the review started, shown the way a session picked in a list is. Both live in the main window: a project window asks it to show them.
// And the dialog that schedules a review.
import { REVIEW_PROMPT } from '../../../../shared/src/activity-text';
import { openSessions, projectWindow, sessionMap } from '../../app/shell/state';
import { showSession } from '../../terminal/terminal-manager';
import type { PProject } from '../projects/types';
import { showScheduleDialog } from '../schedules/ScheduleDialog';
import { selectSession } from '../stopped-session/stopped-session';
import { showJsonlViewer } from '../transcript/viewer';
import type { WantedCall } from '../transcript/wanted-call';

/** How long a started session is waited for in the app's list, and how often it is looked for. */
export const WAIT_TRIES = 8;
export const WAIT_MS = 400;

/** The transcript of a session in the message viewer, at one of its calls when it is named; `title` names a session the app does not know (an old one). */
export function openConversation(sessionId: string, title: string, call?: WantedCall): void {
  if (projectWindow()) void window.api.runInMainWindow('openConversation', [sessionId, title, call]);
  else void showJsonlViewer(sessionMap().get(sessionId) ?? { sessionId, name: title }, call);
}

/** The session a review started: shown when it is open, picked when the list has it, looked for a little while when it does not yet. */
export function openStartedSession(sessionId: string, tries = WAIT_TRIES): void {
  if (projectWindow()) {
    void window.api.runInMainWindow('openStartedSession', [sessionId]);
    return;
  }
  const session = sessionMap().get(sessionId);
  if (openSessions.has(sessionId)) showSession(sessionId);
  else if (session) void selectSession(session);
  else if (tries > 1) setTimeout(() => openStartedSession(sessionId, tries - 1), WAIT_MS);
}

/** A review each week, for the user to look over and save: what its session reads is worked out each time it starts. */
export function scheduleReview(project: PProject): void {
  showScheduleDialog({ projectId: project.id, project, draft: { name: 'Review of the harness', prompt: REVIEW_PROMPT, every: 'week' } });
}
