// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small map in the corner: all of the session map at once. A click, or a drag, moves the map there.
import { memo, useMemo } from 'react';
import type { PointerEvent, ReactElement } from 'react';
import type { MapLayout } from '../../../../shared/src/session-map/layout';
import { miniMap, miniSight, sightAt } from '../../../../shared/src/session-map/mini-map';
import type { MiniMark } from '../../../../shared/src/session-map/mini-map';
import { followDrag } from './follow-drag';
import type { MapMoves } from './use-map-view';

const MOST = { width: 190, height: 150 };

/** They change with the map, not with what is in sight of it. */
const Marks = memo(function Marks({ marks }: Readonly<{ marks: readonly MiniMark[] }>): ReactElement {
  return (
    <>
      {marks.map(({ id, kind, isDimmed, ...place }) => (
        <rect key={id} className={`smap-mark is-${kind}${isDimmed ? ' is-faint' : ''}`} {...place} rx={1} />
      ))}
    </>
  );
});

export function MiniMap({ layout, moves: { view, size, moveTo } }: Readonly<{ layout: MapLayout; moves: MapMoves }>): ReactElement {
  const mini = useMemo(() => miniMap(layout, MOST), [layout]);
  const onPointerDown = (event: PointerEvent<SVGSVGElement>): void => {
    event.stopPropagation();
    if (event.button !== 0) return;
    const { left, top } = event.currentTarget.getBoundingClientRect();
    const show = ({ clientX, clientY }: Pick<MouseEvent, 'clientX' | 'clientY'>): void => moveTo((now) => sightAt(mini, { x: clientX - left, y: clientY - top }, now.zoom, size));
    show(event);
    followDrag(event.currentTarget, show);
  };
  return (
    // Who reads with their ears, or moves with the keys, has the cards themselves.
    <div className="smap-mini" aria-hidden="true" title="All of the map: click or drag to move there">
      <svg width={mini.width} height={mini.height} onPointerDown={onPointerDown} onClick={(event) => event.stopPropagation()}>
        <Marks marks={mini.marks} />
        <rect className="smap-sight" {...miniSight(mini, view, size)} rx={2} />
      </svg>
    </div>
  );
}
