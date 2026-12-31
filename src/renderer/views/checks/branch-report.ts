// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The report of the branch of the session in front, read again while it stays there.
import { useCallback, useEffect, useState } from 'react';
import type { BranchReport } from '../../../common/ipc/agents-checks-api';

const EVERY_MS = 60_000;

export interface BranchState {
  report: BranchReport | null;
  /** Why there is none, once it was asked. */
  error: string;
}

const NONE: BranchState = { report: null, error: '' };

async function readReport(sessionId: string): Promise<BranchState> {
  try {
    const answer = await window.api.getBranchReport(sessionId);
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
  useEffect(() => {
    if (!sessionId) return undefined;
    let isCurrent = true;
    void readReport(sessionId).then((state) => {
      if (isCurrent) setRead({ sessionId, state });
    });
    const timer = setInterval(() => {
      if (!document.hidden) reload();
    }, EVERY_MS);
    return () => {
      isCurrent = false;
      clearInterval(timer);
    };
  }, [sessionId, again, reload]);
  return [read && read.sessionId === sessionId ? read.state : NONE, reload];
}
