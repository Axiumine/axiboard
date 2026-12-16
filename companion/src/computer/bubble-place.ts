// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** A part of the window, as measureInWindow gives it. */
export type Area = { x: number; y: number; width: number; height: number };

/** Between the bubble and the edges of what it is in, and how tall its tail is. */
const EDGE = 8;
export const TAIL = 10;
/** The tail stays this far from the round corners. */
const CORNER = 22;
/** In a window without a sidebar the strip is as wide as the window: the bubble is not. */
const WIDEST = 600;

/**
 * Where the bubble of the notification center goes: under the bell, as wide as
 * the strip it is in (the sidebar's width), down to `bottom` at most, and its
 * tail at the bell, from the bubble's left edge.
 */
export function bubblePlace(bell: Area, strip: Area, bottom: number): { left: number; top: number; width: number; maxHeight: number; tail: number } {
  const width = Math.min(strip.width - 2 * EDGE, WIDEST);
  const middle = bell.x + bell.width / 2;
  const left = Math.max(strip.x + EDGE, Math.min(middle - width / 2, strip.x + strip.width - EDGE - width));
  const top = bell.y + bell.height + TAIL;
  return { left, top, width, maxHeight: bottom - EDGE - top, tail: Math.max(CORNER, Math.min(middle - left, width - CORNER)) };
}
