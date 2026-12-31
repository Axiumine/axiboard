// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The report of the branch of the session in front: read when it comes to the front, and again when a turn of it ends.
// Not on a timer: each reading starts git over the whole change.
import { useCallback, useEffect, useState } from 'react';
import type { SessionBranchReport } from '../../../common/ipc/agents-checks-api';
import { useIpcEvent } from '../../state/useIpcEvent';

export interface BranchState {
  report: SessionBranchReport | null;
  /** Why there is none, once it was asked. */
  error: string;
}

const NONE: BranchState = { report: null, error: '' };

export async function readReport(sessionId: string, repository?: string): Promise<BranchState> {
  try {
    const answer = await window.api.getBranchReport(sessionId, repository);
    return 'error' in answer ? { report: null, error: answer.error } : { report: answer, error: '' };
  } catch (error) {
    return { report: null, error: String(error) };
  }
}

/** The report of `sessionId`, and how to read it again; empty until it was read. */
export function useBranchReport(sessionId: string | null): [BranchState, () => void] {
  const [read, setRead] = useState<{ sessionId: string; state: BranchState } | null>(null);
  const [again, setAgain] = useState(0);
  const reload = useCallback(() => setAgain((count) => count + 1), []);
  useIpcEvent(window.api.onCliBusyState, (id, busy) => {
    if (id === sessionId && !busy) reload();
  });
  useEffect(() => {
    if (!sessionId) return undefined;
    let isCurrent = true;
    void readReport(sessionId).then((state) => {
      if (isCurrent) setRead({ sessionId, state });
    });
    return () => {
      isCurrent = false;
    };
  }, [sessionId, again]);
  return [read && read.sessionId === sessionId ? read.state : NONE, reload];
}
