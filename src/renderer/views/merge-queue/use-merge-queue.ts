// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue for a view: read when it shows, and again each time the main process says it changed.
import { useCallback, useEffect, useState } from 'react';
import type { MergeQueueApi, MergeQueueState } from '../../../common/ipc/merge-queue-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useTabState } from '../factory/tab-state';
import { errorMessage } from '../factory/use-request';

export interface MergeQueueLoad {
  /** The queue, or null while it loads or when it could not be read. */
  state: MergeQueueState | null;
  /** Why it could not be read, or null. */
  error: string | null;
  /** Read it again. */
  reload: () => void;
}

/** The part of window.api that is there: an old test page has none of it. */
export const queueApi = (): Partial<MergeQueueApi> | undefined => window.api;

/** What an answer says; a page whose window.api answers nothing (a test's) has no queue. */
function errorOf(answer: MergeQueueState | { error: string } | null | undefined): string | null {
  if (answer === null || answer === undefined) return 'The merge queue did not answer.';
  return 'error' in answer ? answer.error : null;
}

const isState = (answer: MergeQueueState | { error: string } | null | undefined): answer is MergeQueueState => errorOf(answer) === null;

/**
 * One request from a button of the queue's view: busy while it runs, and its failure, which is kept outside the root so
 * that a redraw of the page does not lose it.
 */
export function useQueueRequest(projectId: string): { error: string | null; busy: boolean; run: (request: () => Promise<object>) => Promise<void> } {
  const [error, setError] = useTabState<string | null>(projectId, 'mq-error', null);
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (request: () => Promise<object>): Promise<void> => {
      setBusy(true);
      try {
        const answer = await request();
        setError('error' in answer ? String(answer.error) : null);
      } catch (cause) {
        setError(errorMessage(cause));
      }
      setBusy(false);
    },
    [setError],
  );
  return { error, busy, run };
}

export function useMergeQueue(projectId: string): MergeQueueLoad {
  // Kept outside the root: the page draws the tab again often, and what was read shows at once while it is read again.
  const [state, setState] = useTabState<MergeQueueState | null>(projectId, 'mq-state', null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const api = queueApi();

  useEffect(() => {
    let live = true;
    const done = (why: string | null): void => {
      if (live) setError(why);
    };
    if (typeof api?.getMergeQueue !== 'function') {
      done('The merge queue is not available here.');
      return undefined;
    }
    api.getMergeQueue(projectId).then(
      (answer) => {
        done(errorOf(answer));
        if (live && isState(answer)) setState(answer);
      },
      (cause: unknown) => done(errorMessage(cause)),
    );
    return () => {
      live = false;
    };
  }, [api, projectId, round, setState]);

  const reload = useCallback(() => setRound((before) => before + 1), []);
  useIpcEvent(api?.onMergeQueueChanged, (changed) => {
    if (changed === projectId) reload();
  });
  return { state: error === null ? state : null, error, reload };
}
