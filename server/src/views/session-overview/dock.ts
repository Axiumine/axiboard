// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions docked beside the cards, as the desktop's: a split layout with one leaf for the cards, kept in the
// page's choices.
import { dockBesideCards, parseTileDock, removeTile, replaceTileId, splitTile, tileIds } from '@axiboard/shared/tile-layout';
import type { TileNode } from '@axiboard/shared/tile-layout-types';
import type { Preferences } from '../../ui/preferences';
import { prefsOf } from './prefs';

export const dockedIds = (dock: TileNode | null): string[] => tileIds(dock);

/** The dock with the session beside the cards; as it was when it is docked already. */
export const docking = (dock: TileNode | null, sessionId: string): TileNode | null => dockBesideCards(dock, sessionId, null);

/** The dock without the session; none once only the cards are left. */
export const undocking = (dock: TileNode | null, sessionId: string): TileNode | null => parseTileDock(removeTile(dock, sessionId));

/** Puts `added` beside a docked session, docking that one first when it is not. */
function splittingDock(dock: TileNode | null, { beside, added, side }: { beside: string; added: string; side: string }): TileNode | null {
  return parseTileDock(splitTile(docking(dock, beside), beside, added, { direction: side }));
}

/** Changes the docks, of every scope, that hold the session. */
function inEveryDock(preferences: Preferences, sessionId: string, change: (dock: TileNode | null) => TileNode | null): void {
  for (const kept of [prefsOf('all'), prefsOf('project')]) {
    const prefs = preferences.get(kept);
    if (dockedIds(prefs.dock).includes(sessionId)) preferences.set(kept, { ...prefs, dock: change(prefs.dock) });
  }
}

/** A docked session that got another id keeps its pane, in the pages of every scope. */
export const rekeyDocks = (preferences: Preferences, from: string, to: string): void => inEveryDock(preferences, from, (dock) => replaceTileId(dock, from, to));

/** A session that ended for good leaves its pane, in the pages of every scope. */
export const undockEverywhere = (preferences: Preferences, sessionId: string): void => inEveryDock(preferences, sessionId, (dock) => undocking(dock, sessionId));

/** The same, kept in the choices of the page of a scope. */
export function splitInDock(preferences: Preferences, scope: string, split: { beside: string; added: string; side: string }): void {
  const kept = prefsOf(scope);
  const prefs = preferences.get(kept);
  preferences.set(kept, { ...prefs, dock: splittingDock(prefs.dock, split) });
}
