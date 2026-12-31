// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useAgentRead } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';
import { useTurnEnded } from '@/agents/quality/useTurnEnded';

/**
 * The report of a session's branch: read when it is asked for, and again when a turn ends. Not on a timer: each reading
 * starts git over the whole change. `sessionId` null: nothing is read.
 */
export function useBranchReport(sessionId: string, on: boolean, repository?: string) {
  const read = useAgentRead('get-branch-report', on ? (repository ? [sessionId, repository] : [sessionId]) : null, { timeoutMs: 60_000 });
  useReadOnArrival(read, on ? `${sessionId} ${repository ?? ''}` : '');
  useTurnEnded(sessionId, () => {
    if (on && read.supported && read.online) void read.reload();
  });
  return read;
}
