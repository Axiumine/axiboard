// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Restart" of a session on the Overview, as the phone app does it: only one that runs and has a conversation to go back
// to, stopped, seen to have ended, then resumed.
import { RESTART_QUESTION } from '@axiboard/shared/overview/widgets/preload';
import { act } from '../../ui/act';
import { messageOf, type Shell } from '../../ui/hooks';
import { readSessions } from '../installers/session';

/** How long a stopped session is waited for before giving up: STEPS times this. */
const STEP_MS = 500;
const STEPS = 20;

async function hasEnded({ link }: Shell, sessionId: string, wait: number): Promise<boolean> {
  for (let tries = 0; tries < STEPS; tries += 1) {
    const active = await link.request('get-active-sessions');
    if (!Array.isArray(active) || !active.includes(sessionId)) return true;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
  return false;
}

async function resume({ link }: Shell, sessionId: string): Promise<void> {
  try {
    await act(link, 'launch-session', { mode: 'resume', sessionId });
  } catch (error) {
    throw new Error(`The session stopped, and did not start again: ${messageOf(error)}. Open it to try again.`, { cause: error });
  }
}

export interface Restarted {
  readonly id: string;
  /** The row already asked: it was drawn while the session worked. */
  readonly busy: boolean;
}

/** False when the user left it. */
export async function restartSession(shell: Shell, { id, busy }: Restarted, wait = STEP_MS): Promise<boolean> {
  const row = (await readSessions(shell.link)).find((one) => one.sessionId === id);
  if (!row) throw new Error('This session has no conversation to go back to yet.');
  if (!row.isRunning) throw new Error('This session is not running any more.');
  const began = !busy && (row.state === 'busy' || row.state === 'subagent');
  if (began && !(await shell.dialogs.confirm({ title: 'Restart', text: RESTART_QUESTION, yes: 'Restart', danger: true }))) return false;
  await act(shell.link, 'stop-session', id);
  if (!(await hasEnded(shell, id, wait))) throw new Error('The session did not stop, so it was not resumed.');
  await resume(shell, id);
  return true;
}
