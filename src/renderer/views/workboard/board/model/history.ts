// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// history.ts — what this window can take back: the changes that undo its own, the last hundred, in memory alone.
import type { BoardOp } from '../../../../../../shared/src/workboard/ops';

const MOST = 100;

export type Way = 'undo' | 'redo';

export class History {
  readonly #done: Record<Way, BoardOp[][]> = { undo: [], redo: [] };

  /** A new change: what was undone can no longer be done again. */
  add(inverse: BoardOp[]): void {
    if (inverse.length === 0) return;
    this.keep('undo', inverse);
    this.#done.redo.length = 0;
  }

  keep(way: Way, ops: BoardOp[]): void {
    if (ops.length === 0) return;
    this.#done[way].push(ops);
    if (this.#done[way].length > MOST) this.#done[way].shift();
  }

  take(way: Way): BoardOp[] | undefined {
    return this.#done[way].pop();
  }

  has(way: Way): boolean {
    return this.#done[way].length > 0;
  }

  clear(): void {
    this.#done.undo.length = 0;
    this.#done.redo.length = 0;
  }
}
