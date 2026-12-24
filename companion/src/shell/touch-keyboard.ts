// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Windows' touch keyboard (a Surface with no keyboard attached) covers the
// bottom of the window. Chromium then slides the whole page up to show the
// field, and the top of the app goes out of sight: here the app takes the room
// left above the keyboard instead, as on a phone.

type Viewport = { height: number; scale: number };

/** A smaller difference is a rounding, or a scroll bar: no keyboard is this low. */
const LOWEST_KEYBOARD = 80;

/** The height left above the keyboard, or null with none (or zoomed in with the fingers, which makes the visible part smaller too). */
export function roomAboveKeyboard(viewport: Viewport, windowHeight: number): number | null {
  return viewport.scale === 1 && viewport.height <= windowHeight - LOWEST_KEYBOARD ? viewport.height : null;
}

/** Keeps the app above the touch keyboard, from now on. */
export function fitAboveKeyboard(page: Window) {
  const viewport = page.visualViewport;
  if (!viewport) return;
  const fit = () => {
    const room = roomAboveKeyboard(viewport, page.innerHeight);
    const { style } = page.document.body;
    style.height = room === null ? '' : `${room}px`;
    // Dialogs and menus are fixed to the window: with this, to the body.
    style.contain = room === null ? '' : 'layout';
    if (room === null) return;
    if (viewport.offsetTop > 0) page.scrollTo(0, 0);
    // What scrolls is lower now: the field in use may have been left under its edge.
    page.document.activeElement?.scrollIntoView({ block: 'nearest' });
  };
  viewport.addEventListener('resize', fit);
  viewport.addEventListener('scroll', fit);
}
