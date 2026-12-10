// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's windows (R21): the two-windows bridge, the drop zone, the
// tabs' tooltips and the undock controller, installed in order.
//
// - installTwoWindows() (two-windows.ts) makes the page's sidebarBridge where
//   at the end of the islands bundle, before every
//   <body> script, so the same listeners as before are mirrored;
// - at DOMContentLoaded, before any other listener of it (a capturing listener
//   on window runs first), so right after the last <body> script, where those
//   three scripts ran: the drop zone, the tab tooltips and the undock buttons
//   (the openers' wrap and the detach a previous run left).
import { currentSidebarBridge, installTwoWindows } from './two-windows';
import { startSidebarFileDrop } from './files-drop';
import { startSidebarTips } from './tips';
import { startSidebarUndock } from './undock';

/** The sidebar's drop zone, tooltips and undock controls, as the three scripts did when they ran. */
export function startSidebarWindowParts(): void {
  startSidebarFileDrop();
  startSidebarTips();
  startSidebarUndock(currentSidebarBridge());
}

/** Called last by islands/index.tsx. */
export function installSidebarWindow(): void {
  installTwoWindows(window);
  window.addEventListener('DOMContentLoaded', startSidebarWindowParts, { capture: true, once: true });
}
