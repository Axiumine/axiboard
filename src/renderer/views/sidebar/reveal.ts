// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the detached sidebar opens shows in the main window (R21; R21b part 2).
//
// The openers below, called right after the user pressed in the sidebar's
// own window (sidebarBridge.justUsed()), first bring the main window forward
// (api.revealMainFromSidebar): a session to type in takes the keyboard too.
// sidebar-undock.js (then undock.tsx until R21b part 2) wrapped these page globals
// on window at DOMContentLoaded; now each owner module wraps its opener
// (`withReveal`), so its callers get the same reveal, and a module's call of
// the unwrapped function skips it as before (views/files/files-view.tsx
// openFileHere, views/plans/controller.tsx openPlan).
import { currentSidebarBridge } from './two-windows';

/** The openers, and whether the main window takes the keyboard (a session to type in). */
export const OPENERS: Readonly<Record<string, boolean>> = {
  openSession: true, launchNewSession: true, launchTerminalSession: true, forkSession: true,
  selectProject: false, openPlan: false, openFileHere: false, showJsonlViewer: false,
  openSettingsViewer: false, openProcessViewer: false, showStatsPage: false,
};

/** Bring the main window forward if the user just pressed in the sidebar's window. */
export function revealFromSidebar(takeFocus: boolean): void {
  if (currentSidebarBridge()?.justUsed()) void window.api.revealMainFromSidebar(takeFocus);
}

/** `fn`, wrapped for the opener `name` (a page global in the tests' worlds): an opener (OPENERS) reveals the main window first; any other name is `fn` itself. */
export function withReveal<F extends (...args: never[]) => unknown>(name: string, fn: F): F {
  if (!Object.prototype.hasOwnProperty.call(OPENERS, name)) return fn;
  const takeFocus = OPENERS[name]!;
  return function (this: unknown, ...args: Parameters<F>) {
    revealFromSidebar(takeFocus);
    return fn.apply(this, args);
  } as F;
}
