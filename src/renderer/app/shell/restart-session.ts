// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Restarts an agent session: stops it, waits for its end and resumes it, so that its shell loads local.sh again. For the
// Preload tab and the Overview, which ask the user first. The main window does it, as it has the terminals: a project's
// tab in a window of its own sends it there, where a failure is told too.
import { messageIn } from '../../../common/unknown-values';
import { destroySession } from '../../terminal/terminal-manager';
import { alertOnTarget } from '../../ui/overlay-target';
import { projectWindow } from '../../views/project-page/project-window';
import { popOutSession } from '../../views/session-window/host';
import { sessionToOpen } from '../../views/session-window/session-window';
import { openSession, unarchiveSessionBeforeOpen } from './open-session';
import { markRestarting } from './restarting';
import { app, openSessions, type AppSession } from './state';

/** `isOver`: it was not running any more, and nothing was done. */
export type RestartAnswer = { ok: true } | { ok: false; error: string; isOver?: true };

/** How long a stopped session is waited for before giving up: 50 times this. */
const STOP_STEP_MS = 200;

/** Those on their way: a second press gets the end of the first. */
const onTheirWay = new Map<string, Promise<RestartAnswer>>();

const isRunning = async (id: string): Promise<boolean> => (await window.api.getActiveSessions()).includes(id);

/** Whether main has seen the session end. */
async function ended(id: string): Promise<boolean> {
  for (let tries = 0; tries < 50; tries++) {
    if (!await isRunning(id)) return true;
    await new Promise(resolve => setTimeout(resolve, STOP_STEP_MS));
  }
  return false;
}

/** Null when it stopped; else why the session is as it was. */
async function stop(id: string): Promise<RestartAnswer | null> {
  if (!await isRunning(id)) return { ok: false, isOver: true, error: 'This session is not running any more.' };
  const stopped = await window.api.stopSession(id);
  return stopped?.ok && await ended(id) ? null : { ok: false, error: stopped?.error || 'The session did not stop, so it was not resumed.' };
}

/** Its ended terminal goes: opening it then resumes it. One that cannot start says why in its terminal, and can be opened again. */
async function resume(session: AppSession, isShown: boolean): Promise<RestartAnswer> {
  const { sessionId } = session;
  app.activePtyIds.delete(sessionId);
  destroySession(sessionId, { forgetPersisted: false, preserveHistory: true });
  const failed = await openSession(session, null, { showFailure: false, isShown });
  if (failed) return { ok: false, error: `The session stopped, and did not start again: ${failed.error || 'no reason was given'}\n\nOpen it to try again.` };
  return { ok: true };
}

/** One in a window of its own goes back there: that window closes with its process. */
async function stopAndResume(session: AppSession, isShown: boolean): Promise<RestartAnswer> {
  const { sessionId } = session;
  const hadItsWindow = !!openSessions.get(sessionId)?.shadow;
  const answer = await stop(sessionId) ?? await resume(session, isShown && !hadItsWindow);
  if (answer.ok && hadItsWindow) popOutSession(sessionId);
  return answer;
}

async function restartNow(id: string, isShown: boolean): Promise<RestartAnswer> {
  const session = openSessions.get(id)?.session ?? await sessionToOpen(id);
  if (!session) return { ok: false, isOver: true, error: 'This session is no longer here.' };
  // Asked before it stops: an archived one would not open again without a yes.
  if (!await unarchiveSessionBeforeOpen(session)) return { ok: true };
  // Its end is not for good: the terminal's history and what is typed in its Chat stay (ipc.ts).
  const restarted = markRestarting(id);
  try {
    return await stopAndResume(session, isShown);
  } catch (err) {
    console.warn('[restart] Could not restart the session', id, err);
    return { ok: false, error: `Could not restart the session: ${messageIn(err)}` };
  } finally {
    restarted();
  }
}

/** With `isShown` the session comes in front once it is resumed. It never rejects. */
export async function restartSession(id: string, { isShown = false }: { isShown?: boolean } = {}): Promise<RestartAnswer> {
  if (projectWindow()) return await window.api.runInMainWindow('restartSession', [id, { isShown }]) ? { ok: true } : { ok: false, error: 'The main window is not open.' };
  const before = onTheirWay.get(id);
  if (before) return before;
  const restart = restartNow(id, isShown).finally(() => { onTheirWay.delete(id); });
  onTheirWay.set(id, restart);
  return restart;
}

/** What a project's window asked for: nobody waits for the answer there. */
export async function restartForWindow(id: string, how?: { isShown?: boolean }): Promise<void> {
  const answer = await restartSession(id, how);
  if (!answer.ok) alertOnTarget(answer.error);
}
