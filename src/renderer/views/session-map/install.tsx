// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map in the page: over it while it is open, or all of the page in a window of its own.
import type { ReactElement } from 'react';
import { useLayoutEffect } from 'react';
import { mountIsland } from '../../app/mount';
import { useValue } from '../../state/useStore';
import { optionalApi } from '../../state/optional-api';
import { isMapOwnWindow } from '../project-page/project-window';
import { queryInPage } from '../sidebar/page-lookups';
import { MapBeside } from './MapBeside';
import { SessionMap } from './SessionMap';
import { mapPlace, openSessionMap } from './map-place';
import { showHere } from './show-here';

/** The page makes room for the map by the classes of what holds them both. */
function MapHost({ frame, isOwn }: Readonly<{ frame: HTMLElement; isOwn: boolean }>): ReactElement | null {
  const { isOpen, isBeside, page, share } = useValue(mapPlace);
  useLayoutEffect(() => {
    frame.classList.toggle('with-map', isOpen);
    frame.classList.toggle('with-page-beside', isOpen && isBeside);
    frame.classList.toggle('with-served-page', isOpen && page !== null);
    frame.style.setProperty('--smap-beside', `${share}%`);
  }, [frame, isOpen, isBeside, page, share]);
  if (!isOpen) return null;
  return (
    <>
      <SessionMap isOwn={isOwn} />
      <MapBeside room={() => frame.clientWidth} />
    </>
  );
}

export function installSessionMap(): void {
  const host = document.getElementById('session-map');
  const frame = host?.parentElement;
  if (!host || !frame) return;
  const isOwn = isMapOwnWindow();
  if (isOwn) openSessionMap();
  mountIsland(host, <MapHost frame={frame} isOwn={isOwn} />);
  queryInPage('#session-map-btn')?.addEventListener('click', openSessionMap);
  optionalApi()?.onTabWindowAction?.(showHere);
}
