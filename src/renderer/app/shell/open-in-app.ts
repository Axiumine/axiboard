// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What open_in_axiboard asks of the main window: a session, or a tab of a
// project. Main asks only while the user looks at the session that wants it.
import type { OpenInAppRequest } from '../../../common/ipc/session-changes-api';
import { selectProject } from '../../views/projects/drawers-render';
import { withReveal } from '../../views/sidebar/reveal';
import { showSession } from '../../terminal/terminal-manager';
import { selectSession } from '../../views/stopped-session/stopped-session';
import { openSessions, sessionMap } from './state';

export function openInApp(request: OpenInAppRequest): void {
  if (request.kind === 'project_tab') {
    withReveal('selectProject', selectProject)(request.projectId, { tab: request.tab });
    return;
  }
  const session = sessionMap().get(request.sessionId);
  if (session) void selectSession(session);
  else if (openSessions.has(request.sessionId)) showSession(request.sessionId);
}
