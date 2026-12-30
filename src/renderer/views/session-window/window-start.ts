// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two starts a session window asks the main window for (host.ts, runForSessionWindow): a new session,
// and a terminal that is not running yet.
import { launchNewSession } from '../../app/shell/open-session';
import { loadProjects } from '../../app/shell/projects';
import { tellStartFailed, tellTerminalFailed } from '../dialogs/session-launch';
import type { openRawTerminalSession } from '../dialogs/session-launch';
import type { SessionWindowArgs } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import type { HostEntry } from './session-window-types';

/** Whether the session window named a session: its row, with its id. */
const isSessionRow = (row: SessionWindowArgs[0]): row is NonNullable<SessionWindowArgs[0]> & { sessionId: string } => !!row?.sessionId;

/** A session window's start with launchNewSession: the launch, and the token of the window's request. */
export function launchFor([project, sessionOptions, opts]: SessionWindowArgs, windowId: unknown): { token: string | null; started: Promise<string | undefined> } {
  // A start that fails is told to the window that asked for it, at once (it would wait for a session that never comes),
  // by the token (relayId) it sent with the start: it may have asked for another one meanwhile.
  const { relayId, ...options } = opts || {};
  const token = typeof relayId === 'string' ? relayId : null;
  const started = launchNewSession(present(project, 'folder to start in'), sessionOptions, { ...options, focus: false, onFailed: (error) => tellStartFailed(windowId, token, error) });
  return { token, started };
}

/** The terminal a session window asks to be started: its row when it named one, and the terminal this window has of it. */
export function terminalAsked([session]: SessionWindowArgs, entries: ReadonlyMap<string, HostEntry>) {
  const known = isSessionRow(session) ? session : null;
  const existing = known ? entries.get(known.sessionId) || null : null;
  return { session, known, existing };
}

/** Tell the window of a terminal that did not start; the id of one that did, with the lists read again. */
export function terminalStarted(windowId: unknown, { session, known }: ReturnType<typeof terminalAsked>, result: Awaited<ReturnType<typeof openRawTerminalSession>> | null): string | null {
  tellTerminalFailed(windowId, session, result);
  if (!result?.ok) return null;
  const { sessionId } = present(known, 'session');
  void loadProjects();
  return sessionId;
}
