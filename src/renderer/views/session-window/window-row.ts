// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row a session window makes of a live session main describes and no list holds yet (session-window.ts, sessionToOpen).
import type { SessionStateAnswer } from '../../../common/ipc/types';
import type { WindowSession } from './session-window-types';

/** The row of a live session that no list holds yet, as main describes it. */
export function rowOfState(id: string, state: SessionStateAnswer): WindowSession {
  const terminal = state.type === 'terminal';
  const now = new Date().toISOString();
  return {
    sessionId: id,
    summary: terminal ? (state.otherCli?.name ?? 'Terminal') : 'New session',
    firstPrompt: '',
    projectPath: state.projectPath,
    projectId: state.projectId || null,
    trackId: state.trackId || null,
    name: null,
    starred: 0,
    archived: 0,
    messageCount: 0,
    modified: now,
    created: now,
    ...(state.otherCli && { otherCli: state.otherCli }),
    ...(terminal ? { type: 'terminal' } : { runtime: state.runtime || 'claude' }),
  };
}
