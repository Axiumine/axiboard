// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's boards for a view: read when it shows, and again each time the main process says one changed.
import { useCallback, useEffect, useState } from 'react';
import type { BoardInfo } from '../../../../shared/src/workboard/types';
import type { WorkboardApi } from '../../../common/ipc/workboard-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useTabState } from '../factory/tab-state';
import { errorMessage } from '../factory/use-request';

export interface WorkboardsLoad {
  /** The boards, or null while they load or when they could not be read. */
  boards: BoardInfo[] | null;
  /** Why they could not be read, or null. */
  error: string | null;
  /** Read them again. */
  reload: () => void;
}

/** The part of window.api that is there: an old test page has none of it. */
const workboardApi = (): Partial<WorkboardApi> | undefined => window.api;

export function useWorkboards(projectId: string): WorkboardsLoad {
  // Kept outside the root: the page draws the tab again often, and what was read shows at once while it is read again.
  const [boards, setBoards] = useTabState<BoardInfo[] | null>(projectId, 'wb-boards', null);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const api = workboardApi();

  useEffect(() => {
    let live = true;
    if (typeof api?.getWorkboards !== 'function') {
      setError('Workboard is not available here.');
      return undefined;
    }
    api.getWorkboards(projectId).then(
      (answer) => {
        if (!live) return;
        setError('error' in answer ? answer.error : null);
        if (!('error' in answer)) setBoards(answer.boards);
      },
      (cause: unknown) => {
        if (live) setError(errorMessage(cause));
      },
    );
    return () => {
      live = false;
    };
  }, [api, projectId, round, setBoards]);

  const reload = useCallback(() => setRound((before) => before + 1), []);
  useIpcEvent(api?.onWorkboardChanged, (change) => {
    if (change.projectId === projectId) reload();
  });
  return { boards: error === null ? boards : null, error, reload };
}
