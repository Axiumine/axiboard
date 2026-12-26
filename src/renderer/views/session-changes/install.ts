// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the page listens to for the tools of sessions: which of them changed
// something, in every window with session menus, and what one of them shows,
// in the main window only.
import { openInApp } from '../../app/shell/open-in-app';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { watchSessionChanges } from '../../state/session-changes';

/** Called by islands/index.tsx. */
export function installSessionChanges(): void {
  watchSessionChanges();
  if (projectWindow() || sessionWindow()) return;
  window.api.onOpenInApp(openInApp);
}
