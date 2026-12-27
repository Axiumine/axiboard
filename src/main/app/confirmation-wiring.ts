// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions to the user, put together with what the app has: the windows
// and phones that hear of them and answer, what makes one a no, and the
// session that waits for one.

import type { WebContents } from 'electron';
import type { Confirmation } from '../../common/ipc/confirmations-api';
import { originOf } from '../../../shared/src/session-origin';
import { ATTENTION_BODY, CONFIRM_PREFIX } from '../alert-words';
import type { Sink } from '../broadcast';
import { isInFront, type SeenWindow } from '../ipc/app-page';
import { registerConfirmations } from '../ipc/confirmations';
import type { IpcMainLike } from '../ipc/handler-types';
import { Confirmations, isForPhones } from '../manage/confirmations';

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
  /** The window a page is in. */
  windowOf?: (page: WebContents) => SeenWindow | null;
}

/** Electron's own, read at the first question: tests load this module without it. */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: Electron is not there when a test loads this module
export const electronWindowOf = (page: WebContents): SeenWindow | null => (require('electron') as typeof import('electron')).BrowserWindow.fromWebContents(page);

const liveSession = (sessions: ConfirmationWiringDeps['activeSessions'], id: string): AskingSession | undefined => [...sessions].find(([key, session]) => (session.realSessionId || key) === id)?.[1];

interface Marked {
  sessionId: string;
  session: AskingSession | undefined;
  asker: 'session' | 'client' | 'quiet';
}

/**
 * Who asks: a session, an app outside Axiboard, or one whose question raises no
 * alert. An alert reaches the phones too, so a question for the computer alone
 * raises none; nor does one of the voice, whose user is there talking to it.
 */
function askerOf({ sessionId, client, where }: Confirmation): Marked['asker'] {
  if (originOf(sessionId) === 'voice') return 'quiet';
  if (client === undefined) return 'session';
  return isForPhones({ where }) ? 'client' : 'quiet';
}

/**
 * The session of a new question is marked for who asks later, and said to who
 * listens now. An app outside Axiboard is no session: only the alerts hear of
 * its question (session-alerts.ts), and the windows mark no row for it.
 */
function startWaiting({ activeSessions, emit }: ConfirmationWiringDeps, question: Confirmation): Marked {
  const { sessionId, title } = question;
  const asker = askerOf(question);
  if (asker === 'client') emit('client-question', sessionId, CONFIRM_PREFIX + title);
  if (asker !== 'session') return { sessionId, session: undefined, asker };
  const session = liveSession(activeSessions, sessionId);
  if (session) session._confirming = true;
  // The phones hear that the session waits, as they see its state; of what, only when they may answer.
  emit('terminal-notification', sessionId, isForPhones(question) ? CONFIRM_PREFIX + title : ATTENTION_BODY, 'attention');
  return { sessionId, session, asker };
}

function stopWaiting({ emit }: ConfirmationWiringDeps, { sessionId, session, asker }: Marked): void {
  if (asker === 'client') emit('client-question-over', sessionId);
  if (asker !== 'session') return;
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
    const still = new Set(open.map((question) => question.id));
    for (const [id, waiting] of marked) {
      if (still.has(id)) continue;
      marked.delete(id);
      stopWaiting(deps, waiting);
    }
  };
}

export function createConfirmations(deps: ConfirmationWiringDeps): Confirmations {
  const { emit, addSink, ipcMain, app, windowOf = electronWindowOf } = deps;
  const waiting = followWaiting(deps);
  const confirmations = new Confirmations({
    changed: (open) => {
      emit('confirmations-changed', open);
      waiting(open);
    },
  });
  registerConfirmations(ipcMain, confirmations, (page) => isInFront(windowOf(page)));
  addSink((channel, [id, newId]) => {
    if (channel === 'process-exited') confirmations.sessionClosed(String(id));
    if (channel === 'session-detected' || channel === 'session-forked') confirmations.rekey(String(id), String(newId));
  });
  app.on?.('will-quit', () => {
    confirmations.closeAll();
  });
  return confirmations;
}
