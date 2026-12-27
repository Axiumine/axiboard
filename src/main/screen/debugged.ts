// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether somebody may be speaking to the app from the inside: through the
// inspector of Node, or as whoever drives its pages, who could press Allow
// there. macOS gives the screen, the mouse and the keyboard to a program of the
// app, and whoever speaks as the app would have them too.
//
// It makes that harder and is no barrier: who is inside already can also take
// this check away.

import * as inspector from 'node:inspector';

export const DEBUGGED = 'Axiboard was started for debugging, so it cannot use the screen, the mouse or the keyboard. Quit it and open it again.';

/** Chromium takes a switch with one dash too. */
const OPENS_PAGES = /^--?remote-debugging-(?:port|pipe)(?:=|$)/;

interface Start {
  argv: readonly string[];
  inspectorUrl: () => string | undefined;
}

/** As it is now: the inspector may be opened while the app runs. */
export function isDebugged({ argv, inspectorUrl }: Start = { argv: process.argv, inspectorUrl: inspector.url }): boolean {
  return inspectorUrl() !== undefined || argv.some((arg) => OPENS_PAGES.test(arg));
}
