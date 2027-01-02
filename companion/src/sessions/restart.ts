// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Restarts an agent session: stops it, waits until the computer has seen it end and resumes it, so that its shell loads
// local.sh again. For the Preload tab and the Overview, which ask the user first.
import { projectSessions, type Project } from '@/projects/model';
import { hasCapability, request, useConnection } from '@/store/connection';
import { sessionState } from './model';

/** It was not running any more, and nothing was done. */
export class SessionOver extends Error {}

/** How long a stopped session is waited for before giving up: 20 times this. */
const STOP_STEP_MS = 500;
const STOP_STEPS = 20;

/** Those on their way: a second press gets the end of the first. */
const onTheirWay = new Map<string, Promise<void>>();

export function isWorking(sessionId: string): boolean {
  const state = sessionState(useConnection.getState().live[sessionId]);
  return state === 'busy' || state === 'subagent';
}

const isRunning = async (sessionId: string): Promise<boolean> => (await request<string[]>('get-active-sessions')).includes(sessionId);

async function hasEnded(sessionId: string): Promise<boolean> {
  for (let tries = 0; tries < STOP_STEPS; tries++) {
    if (!(await isRunning(sessionId))) return true;
    await new Promise((resolve) => setTimeout(resolve, STOP_STEP_MS));
  }
  return false;
}

async function restart(project: Project, sessionId: string): Promise<void> {
  if (!(await isRunning(sessionId))) throw new SessionOver('This session is not running any more.');
  // With no conversation yet there is nothing to resume: the computer starts it again with what it was started with.
  if (!projectSessions(project).some((session) => session.sessionId === sessionId)) {
    if (!hasCapability(useConnection.getState().status, 'start-session-again')) throw new Error('This session has no conversation to go back to yet: restart it on the computer.');
    const again = await request('start-session-again', [sessionId], { timeoutMs: STOP_STEP_MS * STOP_STEPS + 20_000 });
    if (again.error) throw new Error(again.error);
    return;
  }
  const stopped = await request<{ ok?: boolean; error?: string } | null>('stop-session', [sessionId]);
  if (!stopped?.ok || !(await hasEnded(sessionId))) throw new Error(stopped?.error || 'The session did not stop, so it was not resumed.');
  const started = await request<{ error?: string } | null>('launch-session', [{ mode: 'resume', sessionId }]).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
  if (started?.error) throw new Error(`The session stopped, and did not start again: ${started.error}\n\nOpen it to try again.`);
}

/** It rejects with what to tell the user. */
export async function restartSession(project: Project, sessionId: string): Promise<void> {
  const before = onTheirWay.get(sessionId);
  if (before) return before;
  const run = restart(project, sessionId).finally(() => {
    onTheirWay.delete(sessionId);
    void useConnection.getState().refreshLive();
  });
  onTheirWay.set(sessionId, run);
  return run;
}
