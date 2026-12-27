// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { MenuPlace } from './pointer';

// The last press of the mouse (or a finger), and when: what opens a menu just after it.
let last = { x: 0, y: 0, at: -Infinity };
window.addEventListener(
  'pointerdown',
  (event) => {
    last = { x: event.clientX, y: event.clientY, at: performance.now() };
  },
  true,
);

const RECENT_MS = 1500;

/** The pointer's place for a menu it opened; null for one that opens by itself, or from the keyboard. */
export function menuPlace(): MenuPlace | null {
  if (performance.now() - last.at > RECENT_MS) return null;
  return { x: last.x, y: last.y, width: window.innerWidth, height: window.innerHeight };
}
