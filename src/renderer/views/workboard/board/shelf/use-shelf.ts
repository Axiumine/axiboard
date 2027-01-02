// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// use-shelf.ts — reads the boards of a project and remembers which one was open, on this device.
import { useCallback, useEffect, useState } from 'react';
import type { BoardInfo } from '../../../../../../shared/src/workboard/types';
import type { ManageRequest, WorkboardHost } from '../../host';
import type { Shelf } from './shelf';

const remembered = (projectId: string): string => `workboard-board:${projectId}`;

export interface ShelfState {
  shelf: Shelf | null;
  error: string;
}

export function useShelf(host: WorkboardHost, projectId: string): ShelfState {
  const [boards, setBoards] = useState<BoardInfo[]>([]);
  const [chosen, setChosen] = useState(() => localStorage.getItem(remembered(projectId)) ?? '');
  const [error, setError] = useState('');
  const read = useCallback(async () => {
    const answer = await host.boards(projectId);
    if ('error' in answer) setError(answer.error);
    else setBoards(answer.boards);
  }, [host, projectId]);

  useEffect(() => {
    void read();
    return host.subscribe((change) => {
      if (change.projectId === projectId && change.boardId === null) void read();
    });
  }, [host, projectId, read]);

  const show = useCallback(
    (id: string) => {
      localStorage.setItem(remembered(projectId), id);
      setChosen(id);
    },
    [projectId],
  );
  const manage = useCallback(
    async (request: ManageRequest) => {
      const answer = await host.manage(projectId, request);
      if ('error' in answer) return { error: answer.error };
      setBoards(answer.boards);
      if (answer.board && request.do !== 'update') show(answer.board.id);
      return answer.removed ? { removed: answer.removed } : {};
    },
    [host, projectId, show],
  );

  const current = boards.find(({ id }) => id === chosen) ?? boards[0];
  return { shelf: current ? { boards, current, show, manage } : null, error };
}
