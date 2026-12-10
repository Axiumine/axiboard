// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which kind of window this page is: a project's window, a session's window, or the main window (neither). The
// legacy page kept it in the globals PROJECT_WINDOW and SESSION_WINDOW; since R23g the modules that make them
// (views/project-page/project-window.ts, views/session-window/session-window.ts) tell it here, and the modules that
// ask import the answer (app/shell/state.ts re-exports it; views/sidebar/two-windows.ts, which state.ts reaches, imports
// it from here). It imports nothing. The tests' globals are testing/page-names/app/shell/window-mode.ts.
type Rec = Record<string, unknown>;

let projectWindowInfo: Rec | null = null;
let sessionWindowInfo: { sessionId: string } | null = null;

/** The page's project window state (null in the main window), read when called. */
export function projectWindow(): Rec | null {
  return projectWindowInfo;
}

/** The page's session window state (null outside a session window), read when called. */
export function sessionWindow(): { sessionId: string } | null {
  return sessionWindowInfo;
}

/** Set by views/project-page/project-window.ts when the page installs it. */
export function setProjectWindowInfo(info: Rec | null): void {
  projectWindowInfo = info;
}

/** Set by views/session-window/session-window.ts when it loads. */
export function setSessionWindowInfo(info: { sessionId: string } | null): void {
  sessionWindowInfo = info;
}
