// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'node:fs';

import { replaceFile } from './replace-file';

// Where the window was and how large everything is drawn, kept from one run to the next.

export type Bounds = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };
export type Pointer = 'mouse' | 'touch';
export type WindowState = {
  bounds: Bounds | null;
  maximized: boolean;
  /** View › Zoom: steps from the usual size (zoom.ts). */
  zoom: number;
  /** What the app was last used with: the next start is drawn for it from the first moment. */
  pointer: Pointer;
  /** The size last given to each kind of window of its own. */
  owned: Record<string, Size>;
};

export const MIN_SIZE = { width: 400, height: 560 };
export const DEFAULT_SIZE = { width: 1280, height: 820 };
export const OWNED_SIZE = { width: 960, height: 720 };
/** The kinds of windows that open smaller or larger than that the first time. */
export const FIRST_SIZES: Readonly<Record<string, Size>> = { sidebar: { width: 420, height: 820 }, 'session-map': { width: 1320, height: 860 }, note: { width: 560, height: 640 }, 'prompt-improver': { width: 560, height: 640 } };

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** The bounds to open with: those saved when enough of them is still on a screen, else none (the default size, centred). */
export function usableBounds(bounds: unknown, screens: readonly Bounds[]): Bounds | null {
  const b = bounds as Bounds | null;
  if (!b || ![b.x, b.y, b.width, b.height].every(isNumber)) return null;
  const size = { width: Math.max(MIN_SIZE.width, Math.round(b.width)), height: Math.max(MIN_SIZE.height, Math.round(b.height)) };
  const seen = screens.some((s) => {
    const wide = Math.min(b.x + size.width, s.x + s.width) - Math.max(b.x, s.x);
    // The title bar must be in reach: its top, not only a corner of the window.
    return wide >= 120 && b.y >= s.y - 8 && b.y <= s.y + s.height - 60;
  });
  return seen ? { x: Math.round(b.x), y: Math.round(b.y), ...size } : null;
}

/** Where a window of its own opens: at the size its kind had last, a step down and right of `from` (the last one of its kind, or the one it was asked from), inside its screen. */
export function placeBeside(size: Size | undefined, from: Bounds, screen: Bounds): Bounds {
  const STEP = 36;
  const width = Math.min(screen.width, Math.max(MIN_SIZE.width, Math.round(isNumber(size?.width) ? size.width : OWNED_SIZE.width)));
  const height = Math.min(screen.height, Math.max(MIN_SIZE.height, Math.round(isNumber(size?.height) ? size.height : OWNED_SIZE.height)));
  const inside = (at: number, length: number, start: number, room: number) => Math.round(Math.max(start, Math.min(at, start + room - length)));
  return { x: inside(from.x + STEP, width, screen.x, screen.width), y: inside(from.y + STEP, height, screen.y, screen.height), width, height };
}

export function readWindowState(file: string): WindowState {
  let value: Partial<WindowState> | null = null;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    /* the first start, or a damaged file */
  }
  return {
    bounds: value?.bounds ?? null,
    maximized: value?.maximized === true,
    zoom: isNumber(value?.zoom) ? value.zoom : 0,
    pointer: value?.pointer === 'touch' ? 'touch' : 'mouse',
    owned: value?.owned && typeof value.owned === 'object' ? value.owned : {},
  };
}

export function writeWindowState(file: string, state: WindowState) {
  try {
    fs.writeFileSync(`${file}.part`, JSON.stringify(state));
    replaceFile(`${file}.part`, file);
  } catch {
    /* the window opens at its default size next time */
  }
}
