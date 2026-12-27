// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Session windows that come back at the start (main's session-windows.ts openAgain). The panes of a session window are a
// layout kept under the scope 'window:<id>', the session it was first opened for; a window opened again is told that id,
// which may not be the session it shows first now (`windowScope`), and its other sessions that still run
// (`windowSessions`). The main window's page, which drops the layouts of the windows that are gone, spares those the
// settings list as open: before the windows come back it is the list of the last quit, then the one of now.
import { fieldsOf, isList } from '../../../common/unknown-values';

const WINDOW_SCOPE = 'window:';
/** Kept through a reload of the page, which must not take back a session that has left the window since. */
const RESTORED_KEY = 'sessionWindow.restored';

export interface RestoredWindow {
  scope: string;
  others: string[];
}

/** What this session window was before a restart: null for one the user has just opened; no `others` once it has loaded. */
export function restoredWindow(): RestoredWindow | null {
  const query = new URLSearchParams(location.search);
  const scope = query.get('windowScope');
  if (!scope) return null;
  const again = sessionStorage.getItem(RESTORED_KEY) !== null;
  sessionStorage.setItem(RESTORED_KEY, '1');
  return { scope, others: again ? [] : (query.get('windowSessions') ?? '').split('\n').filter(Boolean) };
}

/** The scopes of the session windows the settings list as open. */
async function openScopes(): Promise<Set<unknown>> {
  const { openWindows } = fieldsOf(await window.api.getSetting('global'));
  return new Set(
    (isList(openWindows) ? openWindows : [])
      .map(fieldsOf)
      .filter((entry) => entry.kind === 'session')
      .map((entry) => entry.scope),
  );
}

/** At a main window's first load, `drop` takes the layouts of the session windows that are not to come back. */
export async function dropClosedWindowLayouts(drop: (stale: (scope: string) => boolean) => void): Promise<void> {
  try {
    const open = await openScopes();
    drop((scope) => scope.startsWith(WINDOW_SCOPE) && !open.has(scope.slice(WINDOW_SCOPE.length)));
  } catch (err) {
    console.warn('[session window] Could not read which windows come back; every layout is kept:', err);
  }
}
