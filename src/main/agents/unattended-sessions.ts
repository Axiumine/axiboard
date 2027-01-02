// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the unattended work knows of a session and does to it: what it is doing, and a word to it, typed if it runs and
// as the first message of a resume if it does not.

import { asksUser } from '../session-quiet';
import type { LiveSession } from '../session-states';

/** What a session is doing. 'awaiting': its turn is over and it goes on by itself (session-awaiting.ts).
 * 'circle': it awaits the very session that asks, and neither would go on. */
export type UnattendedState = 'working' | 'waiting' | 'awaiting' | 'circle' | 'idle' | 'ended';

/** What is read of a session, running or not. */
export interface UnattendedSession {
  name: string;
  projectId: string | null;
  folder: string | null;
  cli: string;
  /** The Claude account it runs on, when it says one. */
  account: string | null | undefined;
}

export interface SessionsAccess {
  /** null for a session that neither runs nor has a saved conversation. */
  session: (sessionId: string) => UnattendedSession | null;
  /** `waiterId`: the session that waits for it. */
  state: (sessionId: string, waiterId?: string) => UnattendedState;
  /** Typed when the session waits for input, and kept until it is. */
  type: (sessionId: string, line: string) => void;
  resume: (sessionId: string, line: string) => Promise<{ error?: string | undefined }>;
}

interface Running extends LiveSession {
  claudeAccount?: string | null;
}

/** The running session with this id, under its first one or the one its CLI gave it. */
export function runningSession<S extends Running>(active: ReadonlyMap<string, S>, sessionId: string): S | null {
  const direct = active.get(sessionId);
  if (direct && !direct.exited) return direct;
  for (const session of active.values()) if (!session.exited && session.realSessionId === sessionId) return session;
  return null;
}

/** `waiter`: the session that asks, as it waits for this one. */
export function stateOf(session: LiveSession | null, waiter?: LiveSession | null): UnattendedState {
  if (!session || session.exited) return 'ended';
  if (asksUser(session)) return 'waiting';
  if (session._cliBusy || session._subagentsBusy) return 'working';
  if (!session._awaiting) return 'idle';
  return session._inCircle && waiter?._inCircle ? 'circle' : 'awaiting';
}

/** Types in a running session, or resumes it with the line: why it could not, or null. */
export async function tell(sessions: SessionsAccess, sessionId: string, line: string): Promise<string | null> {
  if (sessions.state(sessionId) !== 'ended') {
    sessions.type(sessionId, line);
    return null;
  }
  return (await sessions.resume(sessionId, line)).error ?? null;
}
