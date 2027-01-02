// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shelf.ts — the boards of the project: which there are and which one is open.
import type { BoardInfo } from '../../../../../../shared/src/workboard/types';
import type { ManageRequest, WorkboardHost } from '../../host';

export interface Shelf {
  boards: BoardInfo[];
  current: BoardInfo;
  show: (id: string) => void;
  /** Creates, renames, duplicates, removes and restores; the board to open when one was made. */
  manage: (request: ManageRequest) => Promise<{ error?: string; removed?: { id: string; name: string; deletedAt: string }[] }>;
}

export type ManageHost = Pick<WorkboardHost, 'manage'>;
