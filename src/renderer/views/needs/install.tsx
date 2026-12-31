// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// “Needs you” in the main window's sidebar. A project's or a session's window lists no other project.
import { mountIsland } from '../../app/mount';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { NeedsYou } from './NeedsYou';

/** Called by islands/index.tsx. */
export function installNeeds(): void {
  const host = document.getElementById('needs-you');
  if (host && !projectWindow() && !sessionWindow()) mountIsland(host, <NeedsYou />);
}
