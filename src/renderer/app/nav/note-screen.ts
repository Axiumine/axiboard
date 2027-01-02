// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a module says when it opens a screen, so that the mouse's back button records it (nav-back.ts) and the session map
// leaves it its place (they import the openers of those screens, which cannot import them).

// The mouse's back button's noteScreen, once installNavBack has run (never in a
// project or a session window): the screen may have changed, record it.
let installed: (() => void) | null = null;

export function setNoteScreen(noteScreen: () => void): void {
  installed = noteScreen;
}

/** What the session map does when a page opens under it (views/session-map/give-way.ts). */
let opened: (() => void) | null = null;

export function onScreenOpens(listener: () => void): void {
  opened = listener;
}

/** A page takes the main area: what was there is hidden. */
export function screenOpens(): void {
  opened?.();
}

/** The main area may have changed: nav-back records what it shows, once it settles (nothing before it installs). */
export function noteScreen(): void {
  screenOpens();
  installed?.();
}
