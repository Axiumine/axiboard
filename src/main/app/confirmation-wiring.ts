// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions to the user, put together with what the app has: the windows
// and phones that hear of them and answer, what makes one a no, and the
// session that waits for one.

import type { Confirmation } from '../../common/ipc/confirmations-api';
import { CONFIRM_PREFIX } from '../alert-words';
import type { Sink } from '../broadcast';
import { registerConfirmations } from '../ipc/confirmations';
import type { IpcMainLike } from '../ipc/handler-types';
import { Confirmations } from '../manage/confirmations';

/** What a question marks, and reads, of a session of main.ts's activeSessions. */
interface AskingSession {
  realSessionId?: string | null;
  /** A question of Axiboard's waits for the user (session-states.ts). */
  _confirming?: boolean;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
}

export interface ConfirmationWiringDeps {
  activeSessions: ReadonlyMap<string, AskingSession>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
  ipcMain: Pick<IpcMainLike, 'handle'>;
  app: { on?: (event: 'will-quit', listener: () => void) => unknown };
}

const liveSession = (sessions: ConfirmationWiringDeps['activeSessions'], id: string): AskingSession | undefined =>
  [...sessions].find(([key, session]) => (session.realSessionId || key) === id)?.[1];

interface Marked {
  sessionId: string;
  session: AskingSession | undefined;
  isClient: boolean;
}

/**
 * The session of a new question is marked for who asks later, and said to who
 * listens now. An app outside Axiboard is no session: only the alerts hear of
 * its question (session-alerts.ts), and the windows mark no row for it.
 */
function startWaiting({ activeSessions, emit }: ConfirmationWiringDeps, { sessionId, title, client }: Confirmation): Marked {
  if (client !== undefined) {
    emit('client-question', sessionId, CONFIRM_PREFIX + title);
    return { sessionId, session: undefined, isClient: true };
  }
  const session = liveSession(activeSessions, sessionId);
  if (session) session._confirming = true;
  emit('terminal-notification', sessionId, CONFIRM_PREFIX + title, 'attention');
  return { sessionId, session, isClient: false };
}

function stopWaiting({ emit }: ConfirmationWiringDeps, { sessionId, session, isClient }: Marked): void {
  if (isClient) {
    emit('client-question-over', sessionId);
    return;
  }
  if (session) session._confirming = false;
  // A question of the CLI's own that still waits keeps the mark.
  if (!(session?._titleAttention || session?._needsAttention)) emit('terminal-notification', sessionId, '', 'answered');
}

/**
 * A session with an open question waits for the user, as with a question of its
 * CLI, so that the lists, the waits and the alerts treat it alike.
 */
function followWaiting(deps: ConfirmationWiringDeps): (open: Confirmation[]) => void {
  const marked = new Map<string, Marked>(); // by question
  return (open) => {
    for (const question of open) {
      const known = marked.get(question.id);
      // Only its session's id can change.
      if (known) known.sessionId = question.sessionId;
      else marked.set(question.id, startWaiting(deps, question));
    }
    const still = new Set(open.map(question => question.id));
    for (const [id, waiting] of marked) {
      if (still.has(id)) continue;
      marked.delete(id);
      stopWaiting(deps, waiting);
    }
  };
}

export function createConfirmations(deps: ConfirmationWiringDeps): Confirmations {
  const { emit, addSink, ipcMain, app } = deps;
  const waiting = followWaiting(deps);
  const confirmations = new Confirmations({
    changed: (open) => {
      emit('confirmations-changed', open);
      waiting(open);
    },
  });
  registerConfirmations(ipcMain, confirmations);
  addSink((channel, [id, newId]) => {
    if (channel === 'process-exited') confirmations.sessionClosed(String(id));
    if (channel === 'session-detected' || channel === 'session-forked') confirmations.rekey(String(id), String(newId));
  });
  app.on?.('will-quit', () => { confirmations.closeAll(); });
  return confirmations;
}
