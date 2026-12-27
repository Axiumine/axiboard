// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The grid of an Overview that is being composed: 12 columns at any width, each widget with what it shows and nothing of it
// that acts. The elements of the widgets stay in one order whatever is moved, so that none loses the focus or its way to its
// new place; the stylesheet gives Tab and the screen readers their order on screen (reading-order).
import { memo, useLayoutEffect, useMemo, useRef } from 'react';
import type { FocusEvent, PointerEvent as ReactPointerEvent, ReactElement, RefObject } from 'react';
import { besides, dropWidget, type Items } from '../../../../../shared/src/overview/edit';
import { placeText, sizeText, titleOf } from '../../../../../shared/src/overview/edit-words';
import { isWidgetId } from '../../../../../shared/src/overview/layout';
import type { Placed } from '../../../../../shared/src/overview/types';
import type { WidgetInput } from '../../../../../shared/src/overview/widget';
import { present } from '../../../../common/present';
import { Icon } from '../../../ui/Icon';
import { PICONS } from '../../../ui/icons';
import type { PProject } from '../../projects/types';
import type { Cell } from '../cells';
import { Widget } from '../Widget';
import { GAP, ROW, type DragHandle, type Held, type How } from './use-drag';

/** Room under the last widget while one is held, to put it there. */
const SPARE = 160;

/** What the widgets show: the project, its sources and the time. */
export type Shown = Readonly<{ project: PProject; sources: WidgetInput['sources']; now: number }>;

type SlotProps = Shown &
  Readonly<{
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    /** Its place in the order of reading. */
    order: number;
    how: How | null;
    /** It was just added: it stands out for a moment. */
    isNew: boolean;
    press: DragHandle['press'];
    onRemove: (id: string) => void;
  }>;

const placeOf = ({ x, y, w, h }: Omit<Placed, 'id'>): Record<`--${string}`, number> => ({ '--x': x, '--y': y, '--w': w, '--h': h });

/** One of a newer version of Axiboard: it stays in the layout, and can be moved and taken away. */
function Unknown({ id }: Readonly<{ id: string }>): ReactElement {
  return (
    <section className="ov-w-card">
      <header className="ov-w-head">
        <h3 className="ov-w-title">{id}</h3>
      </header>
      <div className="ov-w-content">
        <p className="ov-w-said">This version of Axiboard does not have this widget.</p>
      </div>
    </section>
  );
}

const stop = (event: ReactPointerEvent): void => {
  event.stopPropagation();
};

function SlotView({ id, x, y, w, h, order, how, isNew, press, onRemove, project, sources, now }: SlotProps): ReactElement {
  const title = titleOf(id);
  const cell = useMemo<Cell>(() => ({ id, h, grows: false, place: { shape: 'one' }, style: {} }), [id, h]);
  return (
    <div
      className={['ov-e-slot', how && 'is-held', how === 'size' && 'is-sized', isNew && 'is-new'].filter(Boolean).join(' ')}
      style={{ ...placeOf({ x, y, w, h }), '--order': order }}
      data-slot={id}
      role="group"
      tabIndex={0}
      aria-label={title}
      aria-description={`${placeText({ x, y })}, ${sizeText({ w, h })}`}
      onPointerDown={(event) => {
        press(event, id, 'move');
      }}
    >
      <div className="ov-e-still" inert>
        {isWidgetId(id) ? <Widget id={id} cell={cell} project={project} sources={sources} now={now} isStill /> : <Unknown id={id} />}
      </div>
      <span className="ov-e-grip" aria-hidden="true" />
      <button
        type="button"
        className="ov-e-remove"
        title={`Remove ${title}`}
        aria-label={`Remove ${title}`}
        onPointerDown={stop}
        onClick={() => {
          onRemove(id);
        }}
      >
        <Icon svg={PICONS.x(13)} />
      </button>
      <span
        className="ov-e-corner"
        aria-hidden="true"
        onPointerDown={(event) => {
          stop(event);
          press(event, id, 'size');
        }}
      />
    </div>
  );
}

const Slot = memo(SlotView);

/** The element of a widget in the grid. */
export const slotIn = (board: RefObject<HTMLElement | null>, id: string | null | undefined): HTMLElement | undefined => [...present(board.current, 'board').querySelectorAll<HTMLElement>('[data-slot]')].find((slot) => slot.dataset['slot'] === id);

/**
 * The focus of a widget that is gone, removed or undone, goes to the one after it, or before it at the end; to `goOut` when
 * the grid is empty. Returns what hears where the focus is in the grid.
 */
function useKeptFocus(board: RefObject<HTMLElement | null>, items: Items, goOut: () => void): (event: FocusEvent) => void {
  const focused = useRef<string | undefined>(undefined);
  const before = useRef(items);
  useLayoutEffect(() => {
    const last = before.current;
    before.current = items;
    const id = focused.current;
    if (id === undefined || items.some((item) => item.id === id)) return;
    focused.current = undefined;
    // The user is somewhere else by now.
    if (document.activeElement && document.activeElement !== document.body) return;
    const next = slotIn(board, besides(last, id)) ?? slotIn(board, items[0]?.id);
    if (next) next.focus({ preventScroll: true });
    else goOut();
  }, [board, items, goOut]);
  return ({ target }) => {
    focused.current = target.closest<HTMLElement>('[data-slot]')?.dataset['slot'];
  };
}

type EditGridProps = Shown &
  Readonly<{
    board: RefObject<HTMLDivElement | null>;
    items: Items;
    drag: DragHandle;
    /** The widget that was just added, if any. */
    added: string | null;
    onRemove: (id: string) => void;
    /** The last widget is gone, with the focus on it. */
    onEmptied: () => void;
  }>;

/** The widgets as they would be if what is held were let go now. */
const previewOf = (items: Items, held: Held | null): Items => (held?.to ? dropWidget(items, held.id, held.to) : items);

export function EditGrid({ board, items, drag, added, onRemove, onEmptied, ...shown }: EditGridProps): ReactElement {
  const { held, press } = drag;
  const onFocus = useKeptFocus(board, items, onEmptied);
  const preview = useMemo(() => previewOf(items, held), [items, held]);
  // One by its corner has its new size at once; one that is moved follows the pointer from where it was, over the place it would have.
  const landing = held?.to && held.how !== 'size' ? preview.find(({ id }) => id === held.id) : undefined;
  const places = new Map(preview.map((place, order) => [place.id, { ...place, order }]));
  const slots = items
    .map((item) => {
      const place = present(places.get(item.id), 'place of the widget');
      return held?.how === 'move' && item.id === held.id ? { ...item, order: place.order } : place;
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const rows = Math.max(0, ...preview.map(({ y, h }) => y + h), ...(held ? items.map(({ y, h }) => y + h) : []));
  return (
    <div className="ov-e-board" ref={board} role="group" aria-label="Widgets" style={{ height: rows * ROW - (rows ? GAP : 0) + (held ? SPARE : 0) }} onFocus={onFocus}>
      {landing ? <div className="ov-e-landing" aria-hidden="true" style={placeOf(landing)} /> : null}
      {slots.map(({ id, x, y, w, h, order }) => (
        <Slot key={id} {...shown} id={id} x={x} y={y} w={w} h={h} order={order} how={held?.id === id ? held.how : null} isNew={added === id} press={press} onRemove={onRemove} />
      ))}
      {!items.length && !held ? <div className="ov-e-empty">The Overview is empty. Drag a widget here, or press it in the catalogue.</div> : null}
    </div>
  );
}
