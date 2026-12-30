// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area as the Sessions and Projects tabs share it, below the tabs (tabs.ts): the Overview and the mouse's
// back button bring it back too.
import { hideAllViewers } from '../../views/plans/controller';
import { fitAndScroll, showSession } from '../../terminal/terminal-manager';
import { app, el, openSessions } from './state';

// The grid, the active terminal, or the placeholder.
export function restoreTerminalArea(): void {
  hideAllViewers();
  if (app.gridViewActive) {
    // Grid is still set up — just re-show it and refit
    el('placeholder').style.display = 'none';
    el('terminalHeader').style.display = 'none';
    el('gridViewer').style.display = 'block';
    for (const entry of openSessions.values()) {
      if (!entry.closed) fitAndScroll(entry);
    }
  } else if (app.activeSessionId && openSessions.has(app.activeSessionId)) {
    showSession(app.activeSessionId);
  } else {
    el('placeholder').style.display = '';
  }
}
