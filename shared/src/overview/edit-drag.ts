// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit-drag.ts — from the pixels a widget was dragged by to its place or its size in the grid.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Placed } from './types';

/** From one column, or one row, to the next: with the space between them. */
interface GridPitch {
  column: number;
  row: number;
}

interface Offset {
  left: number;
  top: number;
}

const movedBy = ({ x, y }: Placed, { left, top }: Offset, { column, row }: GridPitch): { x: number; y: number } => ({
  x: x + Math.round(left / column),
  y: y + Math.round(top / row),
});

const sizedBy = ({ w, h }: Placed, { left, top }: Offset, { column, row }: GridPitch): { w: number; h: number } => ({
  w: w + Math.round(left / column),
  h: h + Math.round(top / row),
});

/** Where one from the catalogue goes, with the pointer that far inside the grid: a little up and to the left, so that it is under the pointer. */
const pickedTo = ({ left, top }: Offset, { column, row }: GridPitch): { x: number; y: number } => ({
  x: Math.floor(left / column) - 1,
  y: Math.round(top / row) - 1,
});

export type { GridPitch, Offset };
export { movedBy, sizedBy, pickedTo };
