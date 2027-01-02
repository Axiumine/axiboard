// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// held.ts — what of an open board outlives its view: the project page takes the view away when the user goes to another tab
// or project, and the board is found again as it was left, with what is still to send, what can be undone, where it was
// looked at and a conflict not yet settled. Kept for as long as the window is.
import type { BoardInfo } from '../../../../../shared/src/workboard/types';
import type { WorkboardHost } from '../host';
import type { View } from './engine/camera';
import { BoardStore, type Notice } from './model/store';
import type { Conflict } from './session/state';

export interface Held {
  store: BoardStore;
  view: View | null;
  conflict: Conflict | null;
  /** What hears the notices while the board is shown. */
  hear: ((notice: Notice) => void) | null;
  /** Those that came while it was not: heard when it is shown again. */
  missed: Notice[];
}

const boards = new Map<string, Held>();

export function heldBoard(host: WorkboardHost, projectId: string, board: BoardInfo): Held {
  const key = `${projectId}\u0000${board.id}`;
  let held = boards.get(key);
  if (!held) {
    const made: Held = { store: new BoardStore({ host, projectId, board }), view: null, conflict: null, hear: null, missed: [] };
    made.store.notices.on((notice) => (made.hear ? made.hear(notice) : made.missed.push(notice)));
    boards.set(key, made);
    held = made;
  }
  return held;
}
