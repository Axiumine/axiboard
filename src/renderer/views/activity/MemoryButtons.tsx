// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Update memory.md" starts the session that proposes changes to the project's notes, a copy kept first; "Restore memory.md" is
// there once there is a copy, and puts it back after the user has seen which. What could not be done is said beside the buttons.
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { times } from '../../../../shared/src/activity-text';
import type { ActivityMemory } from '../../../../shared/src/activity-types';
import type { ActivityApi } from '../../../common/ipc/activity-api';
import { confirmDestructive } from '../../ui/form-dialog';
import { NOT_HERE, activityApi, answerError, errorText, isAnswer } from './api';
import { formatWhen } from './format';
import { openStartedSession } from './openers';

export const SAME_AS_COPIES = 'memory.md is the same as its copies: there is nothing to restore.';

/** What the user is asked before a copy takes the place of the file. */
export function restoreQuestion({ lines }: ActivityMemory, copy: NonNullable<ActivityMemory['copy']>): string {
  const which = `the copy of ${formatWhen(copy.at)} (${times(copy.lines, 'line')})`;
  if (lines === null) return `memory.md is not there. Bring back ${which}?`;
  return `Replace memory.md (${times(lines, 'line')}) with ${which}? Everything written since then, by the update session, other sessions or you, is taken out. The current file is kept in .axiboard-backup. Stop the update session first if it is still working.`;
}

/** What an action says when it is over: nothing, a reason, or what was done. */
type Said = { error: string } | { done: string } | null;
type MemoryApi = Pick<ActivityApi, 'getActivityMemory' | 'startMemoryUpdate' | 'restoreMemory'>;

function memoryApi(): MemoryApi | null {
  const { getActivityMemory, startMemoryUpdate, restoreMemory } = activityApi() ?? {};
  return getActivityMemory && startMemoryUpdate && restoreMemory ? { getActivityMemory, startMemoryUpdate, restoreMemory } : null;
}

async function update(api: MemoryApi, projectId: string): Promise<Said> {
  const answer = await api.startMemoryUpdate(projectId);
  if (!isAnswer(answer)) return { error: String(answerError(answer)) };
  openStartedSession(answer.sessionId);
  return null;
}

/** Reads the state again, as the file may have changed since the buttons were drawn, then asks. */
async function restore(api: MemoryApi, projectId: string): Promise<Said> {
  const state = await api.getActivityMemory(projectId);
  if (!isAnswer(state)) return { error: String(answerError(state)) };
  if (!state.copy) return { error: SAME_AS_COPIES };
  if (!(await confirmDestructive(restoreQuestion(state, state.copy)))) return null;
  const answer = await api.restoreMemory(projectId, state.copy.name, state.hash);
  if (!isAnswer(answer)) return { error: String(answerError(answer)) };
  return { done: answer.saved === null ? 'memory.md was restored.' : `memory.md was restored. What it held is in .axiboard-backup/${answer.saved}.` };
}

function useMemory(projectId: string) {
  const [copies, setCopies] = useState(0);
  const [busy, setBusy] = useState<'update' | 'restore' | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const look = useCallback(async (): Promise<void> => {
    // A state that cannot be read offers no restore; a press says why.
    const state = await memoryApi()?.getActivityMemory(projectId).catch(() => null);
    if (state && isAnswer(state)) setCopies(state.copies);
  }, [projectId]);
  useEffect(() => { void look(); }, [look]);
  const run = async (which: 'update' | 'restore'): Promise<void> => {
    const api = memoryApi();
    setBusy(which);
    setSaid(null);
    try {
      const action = which === 'update' ? update : restore;
      setSaid(api ? await action(api, projectId) : { error: NOT_HERE });
    } catch (cause) {
      setSaid({ error: errorText(cause) });
    }
    await look();
    setBusy(null);
  };
  return { copies, busy, said, run };
}

export function MemoryButtons({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const { copies, busy, said, run } = useMemory(projectId);
  return (
    <>
      <button type="button" className="ws-ghost ac-memory-update" disabled={busy !== null} title="Starts a session that proposes changes to memory.md. A copy is kept first. Uses your plan's quota." onClick={() => { void run('update'); }}>
        {busy === 'update' ? 'Starting...' : 'Update memory.md'}
      </button>
      {copies > 0 ? <button type="button" className="ws-ghost ac-memory-restore" disabled={busy !== null} onClick={() => { void run('restore'); }}>Restore memory.md</button> : null}
      {said !== null && 'error' in said ? <span className="ac-error ac-review-error" role="alert">{said.error}</span> : null}
      {said !== null && 'done' in said ? <span className="ac-reason ac-memory-done" role="status">{said.done}</span> : null}
    </>
  );
}
