// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window that draws on the screen shows (src/main/screen/drawings.ts
// opens it, src/renderer/views/screen draws it). It goes in the address of the
// page: such a window has no preload, and so no way back to the app.

import type { Mark } from '../main/screen/marks';
import { narrowed } from './narrow';
import { isList, isRecord } from './unknown-values';

export interface ShownDrawing {
  /** For whom it was drawn: a session's name, between quotes. */
  by: string;
  /** The keys that take it away; null when another program has them. */
  keys: string | null;
  /** In points of the display the window covers. */
  marks: Mark[];
}

const isDrawing = (value: unknown): value is ShownDrawing => isRecord(value) && typeof value.by === 'string' && isList(value.marks);

export const drawingHash = (drawing: ShownDrawing): string => encodeURIComponent(JSON.stringify(drawing));

/** A drawing out of the page's address, with its # or without. */
export const readDrawing = (hash: string): ShownDrawing => narrowed(JSON.parse(decodeURIComponent(hash.replace(/^#/, ''))), isDrawing, 'a drawing');
