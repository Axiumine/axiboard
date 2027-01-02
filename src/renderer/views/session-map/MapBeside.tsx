// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The edge between the session map and the page beside it, and the page that a session serves, which takes the place of the
// project's.
import { useCallback, useState } from 'react';
import type { ReactElement } from 'react';
import { useValue } from '../../state/useStore';
import { Splitter } from '../../ui/Splitter';
import { WebPage } from '../web/WebPage';
import { closeBeside } from './map-open';
import { SHARE_RANGE, asShare, mapPlace, setMapPlace } from './map-place';

/** One page for each address: another address is another page. */
function ServedPage({ url }: Readonly<{ url: string }>): ReactElement {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const ref = useCallback((element: HTMLElement | null) => setSlot(element), []);
  return (
    <section className="smap-page" aria-label="Page">
      <div className="smap-page-slot" ref={ref}>
        {slot ? <WebPage container={slot} url={url} title={new URL(url).host} onClose={closeBeside} /> : null}
      </div>
    </section>
  );
}

/** `room`: how wide the map and what is beside it are together. */
export function MapBeside({ room }: Readonly<{ room: () => number }>): ReactElement | null {
  const { isBeside, page, share } = useValue(mapPlace);
  if (!isBeside) return null;
  const resize = (width: number): void => setMapPlace({ share: asShare((width / room()) * 100) });
  return (
    <>
      <Splitter className="smap-edge" min={(room() * SHARE_RANGE[0]) / 100} startSize={() => (room() * share) / 100} onResize={resize} />
      {page ? <ServedPage key={page} url={page} /> : null}
    </>
  );
}
