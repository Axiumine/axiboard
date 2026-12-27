// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running sessions with no terminal in the main window. herdr-core keeps them while Axiboard is closed, and main picks
// them up again at the start (app/hc-adopt.ts); a squad or a schedule starts others from main. The window only drew the
// terminals it opened itself, so the Sessions tab, the grid and the overview showed a few of the running sessions, and
// after a restart one. Each such session is shown a terminal here, hidden, which main reattaches with the screen it
// has. Main is asked to reattach and never to start (`reattachOnly`): one that ended meanwhile stays ended.
import type { AppSession } from './state';
import { app, ideLostSessions, openSessions, projectWindow, sessionMap, sessionWindow } from './state';
import { createTerminalEntry, destroySession } from '../../terminal/terminal-manager';
import { setSessionMcpActive } from '../../views/files/file-panel';
import { shadowSessionsInWindows } from '../../views/session-window/host';
import { endTerminalReplay } from '../../views/session-window/session-window';
import { answerOfStart } from './answer-of-start';
import { stepAsync } from '../step';

/** How many terminals are reattached at once: each one replays its screen. */
const AT_ONCE = 6;

/** Ids being reattached now: a poll that comes before the answer does not ask twice. */
const attaching = new Set<string>();

/** Only the main window shows every session: a project window or a session window has its own. */
const inMainWindow = (): boolean => !projectWindow() && !sessionWindow();

/** The terminal of a running session, made hidden and reattached. One that is not running any more is taken away again. */
async function attach(session: AppSession): Promise<void> {
  const { sessionId, projectPath } = session;
  // A session waits its turn in a long list: its terminal may have been made by the user meanwhile.
  if (openSessions.has(sessionId)) return;
  const entry = createTerminalEntry(session);
  const result = await answerOfStart(() =>
    window.api.openTerminal(sessionId, projectPath, false, {
      reattachOnly: true,
      ...(session.type === 'terminal' ? { type: 'terminal' } : {}),
    }),
  );
  endTerminalReplay(entry, result);
  // Taken away meanwhile (closed, moved to a window): nothing to say of it.
  if (openSessions.get(sessionId) !== entry) return;
  if (!result.ok) {
    destroySession(sessionId, { forgetPersisted: false, preserveHistory: true });
    return;
  }
  setSessionMcpActive(sessionId, !!result.mcpActive);
  if (result.ideLost) ideLostSessions.add(sessionId);
  else ideLostSessions.delete(sessionId);
}

/** The sessions to reattach: one in a window of its own stays there (a main window loaded again). */
async function notInWindows(sessions: AppSession[]): Promise<AppSession[]> {
  const here = await shadowSessionsInWindows(sessions);
  for (const session of sessions) if (!here.includes(session)) attaching.delete(session.sessionId);
  return here;
}

/**
 * Gives a terminal to each running session that has none here and that the lists know (a session main started a moment
 * ago is known by the next list). Archived ones are left out. Run at the start, and after each poll of the running
 * sessions, in the main window only.
 */
export async function attachRunningSessions(ids: ReadonlySet<string> | readonly string[] = app.activePtyIds): Promise<void> {
  if (!inMainWindow()) return;
  const sessions: AppSession[] = [];
  for (const id of ids) {
    const session = sessionMap().get(id);
    if (!session || session.archived || openSessions.has(id) || attaching.has(id)) continue;
    attaching.add(id);
    sessions.push(session);
  }
  const here = await notInWindows(sessions);
  for (let i = 0; i < here.length; i += AT_ONCE) {
    await Promise.all(here.slice(i, i + AT_ONCE).map((session) => stepAsync(`attach running session ${session.sessionId}`, () => attach(session)).finally(() => attaching.delete(session.sessionId))));
  }
}
