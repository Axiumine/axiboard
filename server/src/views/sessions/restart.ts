// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Restarts an agent session: stops it, waits until the engine has seen it end and resumes it, so that its shell loads
// local.sh again.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { act } from '../../ui/act';
import { attempt } from '../attempt';
import { start, type Deps } from './session-actions';

/** How long a stopped session is waited for before giving up: STEPS times this. */
const STEP_MS = 500;
const STEPS = 20;

async function hasEnded(deps: Deps, sessionId: string, wait: number): Promise<boolean> {
  for (let tries = 0; tries < STEPS; tries += 1) {
    const active = await deps.link.request('get-active-sessions');
    if (!Array.isArray(active) || !active.includes(sessionId)) return true;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return false;
}

export async function restart(deps: Deps, session: Session, wait = STEP_MS): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Restart this session?', text: `${sessionTitle(session)}\n\nIt stops and resumes, so that its shell loads local.sh again.`, yes: 'Restart', danger: true }))) return;
  const ended = await attempt(deps.dialogs, async () => {
    await act(deps.link, 'stop-session', session.sessionId);
    if (!(await hasEnded(deps, session.sessionId, wait))) throw new Error('The session did not stop, so it was not resumed.');
  });
  if (ended) await start(deps, { mode: 'resume', sessionId: session.sessionId }, 'The session stopped, and did not start again: open it to try again.');
}
