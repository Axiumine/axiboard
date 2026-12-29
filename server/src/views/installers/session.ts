// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions an install or a command can be typed in: what each is and how it is now.
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { LiveState, Session } from '@axiboard/shared/remote/dto';
import { cliLabel, liveFromStates, sessionState, sessionTitle, shortProjectPath, type SessionState } from '@axiboard/shared/session-rows';
import type { Link } from '../../link/link';
import type { Choice, Dialogs } from '../../ui/contract';

export interface SessionRow {
  readonly sessionId: string;
  readonly projectId: string | null;
  readonly title: string;
  /** The end of its folder's path. */
  readonly folder: string;
  /** The CLI's id, and its name ('Terminal' for a plain one). */
  readonly cli: string;
  readonly label: string;
  readonly isTerminal: boolean;
  readonly state: SessionState;
  readonly isRunning: boolean;
}

/** The events after which the sessions are read again. */
export const SESSION_EVENTS: readonly DesktopEvent[] = ['projects-changed', 'session-detected', 'cli-busy-state', 'cli-subagent-state', 'session-alert', 'session-alert-cleared', 'process-exited'];

function rowOf(session: Session, live: LiveState | undefined): SessionRow {
  return {
    sessionId: session.sessionId,
    projectId: session.projectId ?? null,
    title: sessionTitle(session),
    folder: shortProjectPath(session.projectPath),
    cli: session.runtime || 'claude',
    label: cliLabel(session),
    isTerminal: session.type === 'terminal',
    state: sessionState(live),
    isRunning: !!live && !live.exited,
  };
}

const isList = (value: unknown): value is unknown[] => Array.isArray(value);

/** Every session that is not archived. */
export async function readSessions(link: Link): Promise<SessionRow[]> {
  const [folders, states] = await Promise.all([link.request('get-projects'), link.request('get-session-states')]);
  const live = liveFromStates(isList(states) ? states : []);
  return folders.flatMap(({ sessions }) => sessions.filter((session) => !session.archived).map((session) => rowOf(session, live[session.sessionId])));
}

const sessionChoice = ({ sessionId, title, folder, label, state, isRunning }: SessionRow): Choice => ({ id: sessionId, title, detail: `${folder} · ${label} · ${isRunning ? state : 'not running'}` });

/** Asks for one of the sessions; null when the user leaves it or there is none. */
export async function pickSession(dialogs: Dialogs, rows: readonly SessionRow[]): Promise<SessionRow | null> {
  if (!rows.length) {
    dialogs.notice('There is no session.', 'error');
    return null;
  }
  const id = await dialogs.pick({ title: 'Session', choices: rows.map(sessionChoice) });
  return rows.find((row) => row.sessionId === id) ?? null;
}
