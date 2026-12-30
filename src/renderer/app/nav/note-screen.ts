// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a module says when it opens a screen, so that the mouse's back button records it (nav-back.ts, which imports the
// openers of those screens: they cannot import it).

// The mouse's back button's noteScreen, once installNavBack has run (never in a
// project or a session window): the screen may have changed, record it.
let installed: (() => void) | null = null;

export function setNoteScreen(noteScreen: () => void): void {
  installed = noteScreen;
}

/** The main area may have changed: nav-back records what it shows, once it settles (nothing before it installs). */
export function noteScreen(): void {
  installed?.();
}
