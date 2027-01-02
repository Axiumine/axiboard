// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// spatial-index.ts — which elements are near a place: a grid of squares, each with the ids of what touches it.
import { touches } from '../../../../../../shared/src/workboard/geometry';
import type { Box } from '../../../../../../shared/src/workboard/types';

const CELL = 512;

function cellsOf([x, y, w, h]: Box): string[] {
  const cells: string[] = [];
  for (let across = Math.floor(x / CELL); across <= Math.floor((x + w) / CELL); across++) {
    for (let down = Math.floor(y / CELL); down <= Math.floor((y + h) / CELL); down++) cells.push(`${across}:${down}`);
  }
  return cells;
}

export class SpatialIndex {
  readonly #cells = new Map<string, Set<string>>();
  readonly #boxes = new Map<string, Box>();

  set(id: string, box: Box): void {
    this.delete(id);
    this.#boxes.set(id, box);
    for (const cell of cellsOf(box)) {
      const ids = this.#cells.get(cell);
      if (ids) ids.add(id);
      else this.#cells.set(cell, new Set([id]));
    }
  }

  delete(id: string): void {
    const box = this.#boxes.get(id);
    if (!box) return;
    this.#boxes.delete(id);
    for (const cell of cellsOf(box)) this.#cells.get(cell)?.delete(id);
  }

  clear(): void {
    this.#cells.clear();
    this.#boxes.clear();
  }

  boxOf(id: string): Box | undefined {
    return this.#boxes.get(id);
  }

  /** The ids of what touches a box. A box that covers more squares than there are elements is answered by looking at all. */
  query(box: Box): string[] {
    const [, , w, h] = box;
    const found = new Set<string>();
    if ((w / CELL + 2) * (h / CELL + 2) > this.#boxes.size) {
      for (const id of this.#boxes.keys()) found.add(id);
    } else {
      for (const cell of cellsOf(box)) for (const id of this.#cells.get(cell) ?? []) found.add(id);
    }
    return [...found].filter((id) => touches(box, this.#boxes.get(id) ?? box));
  }
}
