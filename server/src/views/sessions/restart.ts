// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Restarts an agent session: stops it, waits until the engine has seen it end and resumes it, so that its shell loads
// local.sh again.
import type { Session } from '@axiboard/shared/remote/dto';
import { sessionTitle } from '@axiboard/shared/session-rows';
import { act } from '../../ui/act';
import { hasEnded, STEP_MS } from '../../ui/has-ended';
import { attempt } from '../attempt';
import { start, type Deps } from './session-actions';

export async function restart(deps: Deps, session: Session, wait = STEP_MS): Promise<void> {
  if (!(await deps.dialogs.confirm({ title: 'Restart this session?', text: `${sessionTitle(session)}\n\nIt stops and resumes, so that its shell loads local.sh again.`, yes: 'Restart', danger: true }))) return;
  const ended = await attempt(deps.dialogs, async () => {
    await act(deps.link, 'stop-session', session.sessionId);
    if (!(await hasEnded(deps.link, session.sessionId, wait))) throw new Error('The session did not stop, so it was not resumed.');
  });
  if (ended) await start(deps, { mode: 'resume', sessionId: session.sessionId }, 'The session stopped, and did not start again: open it to try again.');
}
