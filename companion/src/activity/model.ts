// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One copy for the phone and for the terminal: shared/src/activity-rows.ts.

import { projectSessions, type Project } from '@/projects/model';

export * from '@axiboard/shared/activity-rows';

/** Whether the conversation of a session is on the phone's project: a session the computer indexed may be gone from the project (archived and deleted). */
export function conversationOpens(project: Project, sessionId: string): boolean {
  return projectSessions(project).some((session) => session.sessionId === sessionId);
}
