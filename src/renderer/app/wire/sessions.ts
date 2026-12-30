// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session views are given of the views that import them: the tile view's neighbours, the message viewer's
// (and the project page's) stopped session panel and what the Session Overview reads of the page.
import { wireOverviewOuter } from '../../views/overview/overview-outer';
import * as windows from '../../views/session-window/host';
import * as sessionsTab from '../../views/sessions-tab/sessions-tab';
import * as split from '../../views/split/session-split';
import * as stoppedSessions from '../../views/stopped-session/stopped-session';
import { setStoppedPanel } from '../../views/stopped-session/stopped-seam';
import { setTileNeighbours } from '../../views/tiles/tile-own';

export function wireSessions(): void {
  setTileNeighbours({ split, windows, sessionsTab });
  setStoppedPanel(stoppedSessions);
  wireOverviewOuter();
}
