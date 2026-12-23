// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Close pane": the session in front leaves the split it is shown in and keeps
// running, as Remove from split does. Only a split that is on screen changes:
// the Session Overview's own on the Overview, else the Session tab's.
import { isOverviewDocked, undockFromOverview } from '../../views/overview/dock';
import { isSessionOverviewOpen } from '../../views/overview/overview';
import { removeFromSplit, tileCurrentId, tileState, tileStore, tileViewOnScreen } from '../../views/tiles/tile-view';
import { el } from '../shell/state';

/** The Session tab's split shows the session: not behind the Chat. */
function inSplitOnScreen(sessionId: string): boolean {
  if (!tileViewOnScreen() || el('terminalArea').classList.contains('sessions-chat')) return false;
  return !!tileStore().layoutOf(tileCurrentId(sessionId), tileState.scope);
}

export function canClosePane(sessionId: string): boolean {
  return isSessionOverviewOpen() ? isOverviewDocked(sessionId) : inSplitOnScreen(sessionId);
}

export function closePane(sessionId: string): void {
  if (!canClosePane(sessionId)) return;
  if (isSessionOverviewOpen()) undockFromOverview(sessionId);
  else removeFromSplit(sessionId);
}
