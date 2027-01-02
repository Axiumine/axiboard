// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The head of the grid: a button for each column, which opens its menu, is dragged to move it and resized by its edge.
import { useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import type { Property } from '../../../../../shared/src/workboard/data/model';
import { isOwn, type Open } from './context';
import { Ico } from './icons';
import { NewPropertyMenu, PropertyMenu } from './property-menu';
import { movedColumn, widthOf } from './view-ops';

interface Props {
  open: Open;
  columns: readonly Property[];
  /** The width of a column while it is being resized. */
  onResize: (id: string, width: number | null) => void;
  widths: ReadonlyMap<string, number>;
}

/** Follows a drag of the mouse or a finger until it is let go. */
function follow(event: ReactPointerEvent, onMove: (moved: PointerEvent) => void, onEnd: (last: PointerEvent) => void): void {
  const page = event.currentTarget.ownerDocument;
  const end = (last: PointerEvent): void => {
    page.removeEventListener('pointermove', onMove);
    page.removeEventListener('pointerup', end);
    onEnd(last);
  };
  page.addEventListener('pointermove', onMove);
  page.addEventListener('pointerup', end);
}

function useColumnDrag({ open, columns, onResize }: Readonly<Props>) {
  const dragged = useRef(false);
  const resize = (event: ReactPointerEvent, property: Property): void => {
    event.preventDefault();
    event.stopPropagation();
    const from = event.clientX;
    const had = widthOf(open.view, property);
    const widthAt = (at: PointerEvent): number => Math.max(60, Math.min(800, had + at.clientX - from));
    follow(
      event,
      (moved) => onResize(property.id, widthAt(moved)),
      (last) => {
        onResize(property.id, null);
        open.setView({ widths: { ...open.view.widths, [property.id]: widthAt(last) } });
      },
    );
  };
  const move = (event: ReactPointerEvent, property: Property): void => {
    dragged.current = false;
    if (property.type === 'title' || event.button !== 0) return;
    const from = event.clientX;
    follow(
      event,
      (moved) => {
        if (Math.abs(moved.clientX - from) > 8) dragged.current = true;
      },
      (last) => {
        const page = (last.target as Element).ownerDocument;
        const over = page.elementFromPoint(last.clientX, last.clientY)?.closest('[data-wbd-column]');
        const to = columns.findIndex((one) => one.id === over?.getAttribute('data-wbd-column'));
        if (dragged.current && to >= 0) open.setView(movedColumn(open.state.def.properties, open.view, property.id, to));
      },
    );
  };
  return { resize, move, dragged };
}

export function GridHeader(props: Readonly<Props>): ReactElement {
  const { open, columns, widths } = props;
  const [menu, setMenu] = useState<{ id: string | null; anchor: Element } | null>(null);
  const { resize, move, dragged } = useColumnDrag(props);
  const shown = columns.find((property) => property.id === menu?.id);
  const sortOf = (id: string): string => {
    const dir = open.view.sorts?.find((sort) => sort.property === id)?.dir;
    return dir === undefined ? '' : { asc: '↑', desc: '↓' }[dir];
  };
  const close = (): void => setMenu(null);
  return (
    <div className="wbd-row wbd-head" role="row">
      {columns.map((property) => (
        <div key={property.id} className="wbd-th" role="columnheader" style={{ width: widths.get(property.id) }} data-wbd-column={property.id}>
          <button
            type="button"
            onPointerDown={(event) => move(event, property)}
            onClick={(event) => {
              if (!dragged.current) setMenu({ id: property.id, anchor: event.currentTarget });
            }}
          >
            <Ico name={property.type} />
            <span className="wbd-cut">{property.name}</span>
            <i>{sortOf(property.id)}</i>
          </button>
          <span className="wbd-resize" aria-hidden="true" onPointerDown={(event) => resize(event, property)} />
        </div>
      ))}
      {isOwn(open) && (
        <div className="wbd-th wbd-more" role="columnheader">
          <button type="button" aria-label="New property" onClick={(event) => setMenu({ id: null, anchor: event.currentTarget })}>
            <Ico name="plus" />
          </button>
        </div>
      )}
      {shown && menu && <PropertyMenu open={open} property={shown} anchor={menu.anchor} onClose={close} />}
      {menu?.id === null && <NewPropertyMenu open={open} anchor={menu.anchor} onClose={close} />}
    </div>
  );
}
