// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Escape in the session map: it closes what is beside it, then the details, then the map.
import { useEffect } from 'react';
import type { RefObject } from 'react';
import { openContextMenu } from '../../ui/context-menu';
import { closeBeside } from './map-open';
import { closeSessionMap, mapPlace, setMapPlace } from './map-place';

/** A dialog or a menu over the map takes the key for itself. */
const isUnderSomething = (map: HTMLElement): boolean => openContextMenu() !== null || map.ownerDocument.querySelector('.smap-popover, [class*="-overlay"]:not([hidden])') !== null;

/** In the page beside the map the key is the session's: it stops it. */
const isElsewhere = (map: HTMLElement, { target }: KeyboardEvent): boolean => target instanceof Node && target !== map.ownerDocument.body && !map.contains(target);

/** What is open last closes first; false when nothing is left to close. */
function closeLast(isOwn: boolean): boolean {
  const { isBeside, chosen } = mapPlace.get();
  if (isBeside) closeBeside();
  else if (chosen) setMapPlace({ chosen: null });
  else if (!isOwn) closeSessionMap();
  else return false;
  return true;
}

export function useMapKeys(map: RefObject<HTMLElement | null>, isOwn: boolean): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const element = map.current;
      if (event.key !== 'Escape' || event.defaultPrevented || !element) return;
      if (isUnderSomething(element) || isElsewhere(element, event)) return;
      if (closeLast(isOwn)) event.preventDefault();
    };
    const page = map.current?.ownerDocument;
    page?.addEventListener('keydown', onKey);
    return () => page?.removeEventListener('keydown', onKey);
  }, [map, isOwn]);
}
