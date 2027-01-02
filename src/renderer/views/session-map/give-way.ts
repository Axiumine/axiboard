// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar stays in sight beside the session map: what is opened from there, from a menu or with a key is the page under
// the map, so the map leaves it its place. With a page beside the map it opens there, and the map stays.
import { onScreenOpens } from '../../app/nav/note-screen';
import { app } from '../../app/shell/state';
import { wrapShowSession } from '../../terminal/terminal-manager';
import { elementOf } from '../../ui/event-target';
import { listenOnBothWindows } from '../sidebar/page-lookups';
import { closeSessionMap, mapPlace } from './map-place';

/** A page that opens this soon after a click or a key is what the user asked for; later it is the app that draws it again. */
const SOON_MS = 3000;

export function installGiveWay(): void {
  let askedAt = -Infinity;
  const heard = (event: Event): void => {
    // The map closes by itself for what is opened from its own cards.
    if (!elementOf(event.target)?.closest('.smap')) askedAt = Date.now();
  };
  for (const type of ['pointerdown', 'keydown']) listenOnBothWindows('window', type, heard, { capture: true });
  const giveWay = (isAsked: boolean): void => {
    const { isOpen, isBeside } = mapPlace.get();
    if (isOpen && !isBeside && isAsked) closeSessionMap();
  };
  const isSoon = (): boolean => Date.now() - askedAt < SOON_MS;
  onScreenOpens(() => giveWay(isSoon()));
  // Another session than the one on show is always asked for: from a notification too, which is no click in the page.
  wrapShowSession((current) => (sessionId, ...rest) => {
    giveWay(isSoon() || sessionId !== app.activeSessionId);
    current(sessionId, ...rest);
  });
}
