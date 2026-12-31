// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { TileSide } from '@axiboard/shared/tile-layout-types';

const ARROWS: Record<string, TileSide> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

/** The side an arrow key points to, or null for another key. */
export const sideOfKey = (key: string): TileSide | null => ARROWS[key] ?? null;
