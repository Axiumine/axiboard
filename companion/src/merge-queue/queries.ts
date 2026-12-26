// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { useCapability, useConnection } from '@/store/connection';
import type { MergeQueueStateDto } from '@axiboard/shared/remote/dto-merge-queue';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

// A project's merge queue, on the computer (remote-merge-queue.ts): its state and what the user does to it.

/** A retry, a fixer or turning the queue on writes in the repository, and may push a branch: longer than a read takes. An approval is answered before its push ends. */
const ACTION_TIMEOUT_MS = 120_000;

/** Whether the computer has the merge queue for phones (a desktop older than it does not). */
export function useMergeQueueSupported(): boolean {
  return useCapability('get-merge-queue');
}

/** The state of a project's queue, read again when the computer says it changed (merge-queue-changed, store/connection). */
export function useMergeQueue(projectId: string | undefined, enabled = true) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useMergeQueueSupported();
  return useQuery({
    queryKey: ['merge-queue', projectId],
    queryFn: () => act<MergeQueueStateDto>('get-merge-queue', [projectId]),
    enabled: online && supported && enabled && !!projectId,
  });
}

/** The end of the check's output for a rejected entry; the computer's refusal is thrown. */
export function readQueueLog(projectId: string, entryId: string): Promise<{ text: string }> {
  return act<{ text: string }>('read-merge-queue-log', [projectId, entryId]);
}

/**
 * What a button of the Queue tab does: the request is sent and the state read again, in the background. `busy` is true
 * while one is on its way; `error` holds the computer's last refusal until the next one goes out. `run` gives the
 * answer, or null when it was refused.
 */
export function useQueueRequest(projectId: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async <T>(method: RemoteMethod, params: readonly unknown[] = []): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      return await act<T>(method, [projectId, ...params], { timeoutMs: ACTION_TIMEOUT_MS });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
      void queryClient.invalidateQueries({ queryKey: ['merge-queue', projectId] });
    }
  };
  return { busy, error, run };
}
