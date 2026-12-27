// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session, or the voice, changed in Axiboard, kept as it is now, and the
// user's undo of it.
import { useCallback, useEffect, useState } from 'react';
import type { SessionChangeRow } from '../../../common/ipc/session-changes-api';
import { useIpcEvent } from '../../state/useIpcEvent';

export interface SessionChanges {
  /** The newest first; null until they were read. */
  rows: SessionChangeRow[] | null;
  /** An undo is being made. */
  busy: boolean;
  /** Why the last undo was refused, and of which change. */
  refusal: { id: number; why: string } | null;
  undo: (id: number) => Promise<void>;
}

export function useSessionChanges(sessionId: string): SessionChanges {
  const [rows, setRows] = useState<SessionChangeRow[] | null>(null);
  const [refusal, setRefusal] = useState<SessionChanges['refusal']>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (): Promise<void> => {
    setRows(await window.api.getSessionChanges(sessionId));
  }, [sessionId]);
  useEffect(() => {
    void load();
  }, [load]);
  useIpcEvent(window.api.onSessionChangesChanged, () => {
    void load();
  });
  const undo = async (id: number): Promise<void> => {
    setBusy(true);
    const answer = await window.api.undoSessionChange(sessionId, id);
    setRefusal(answer.ok ? null : { id, why: answer.error });
    await load();
    setBusy(false);
  };
  return { rows, busy, refusal, undo };
}
