// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Moving and enlarging the map: dragging it, the wheel, two fingers, and bringing a card in sight.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent, RefObject } from 'react';
import type { MapLayout } from '../../../../shared/src/session-map/layout';
import { followDrag } from './follow-drag';
import { broughtIn, fitted, zoomed } from './map-view';
import type { MapView, Size } from './map-view';

const STEP = 1.2;
/** A click moves the pointer a little: under this it moved nothing. */
const STILL = 4;

export interface MapMoves {
  view: MapView;
  size: Size;
  fit: () => void;
  zoomBy: (steps: number) => void;
  /** As large as it is drawn. */
  full: () => void;
  bringIn: (id: string) => void;
  moveTo: (next: (view: MapView) => MapView) => void;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  /** The click that ends a drag is not one. */
  wasDragged: () => boolean;
}

/** The size of the canvas, followed as the window and what is beside it change. */
function useSize(canvas: RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = canvas.current;
    /* v8 ignore if -- the ref is set before the effects run */ if (!element) return undefined;
    const read = (): void => setSize({ width: element.clientWidth, height: element.clientHeight });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    return () => watch.disconnect();
  }, [canvas]);
  return size;
}

/** The wheel moves the map; with Ctrl or Cmd, and with two fingers on a trackpad, it enlarges it. React's own listener could not stop the page. */
function useWheel(canvas: RefObject<HTMLElement | null>, change: (next: (view: MapView) => MapView) => void): void {
  useEffect(() => {
    const element = canvas.current;
    /* v8 ignore if -- the ref is set before the effects run */ if (!element) return undefined;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      const at = { x: event.clientX - left, y: event.clientY - top };
      if (event.ctrlKey || event.metaKey) change((view) => zoomed(view, Math.exp(-event.deltaY / 220), at));
      else change((view) => ({ ...view, x: view.x - event.deltaX, y: view.y - event.deltaY }));
    };
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [canvas, change]);
}

/** Dragging the map with the pointer. */
function useDrag(change: (next: (view: MapView) => MapView) => void): Pick<MapMoves, 'onPointerDown' | 'wasDragged'> {
  const dragged = useRef(false);
  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      dragged.current = false;
      let last = { x: event.clientX, y: event.clientY };
      followDrag(event.currentTarget, (moved) => {
        const [x, y] = [moved.clientX - last.x, moved.clientY - last.y];
        if (!dragged.current && Math.hypot(x, y) < STILL) return;
        dragged.current = true;
        last = { x: moved.clientX, y: moved.clientY };
        change((view) => ({ ...view, x: view.x + x, y: view.y + y }));
      });
    },
    [change],
  );
  return { onPointerDown, wasDragged: useCallback(() => dragged.current, []) };
}

/** `fitKey`: what the map is fitted again for, when it changes. */
export function useMapView(canvas: RefObject<HTMLElement | null>, layout: MapLayout, fitKey: string): MapMoves {
  const size = useSize(canvas);
  const [view, setView] = useState<MapView>({ x: 24, y: 24, zoom: 1 });
  const isTouched = useRef(false);
  const latest = useRef({ layout, size });
  latest.current = { layout, size };
  const change = useCallback((next: (view: MapView) => MapView) => {
    isTouched.current = true;
    setView(next);
  }, []);
  const fit = useCallback(() => {
    const now = latest.current;
    isTouched.current = false;
    if (now.size.width > 0) setView(fitted(now.layout, now.size));
  }, []);
  useLayoutEffect(fit, [fit, fitKey]);
  // Until somebody moves it, the map stays fitted as the window and what is in it change.
  const { width, height } = layout;
  useLayoutEffect(() => {
    if (!isTouched.current) fit();
  }, [fit, size, width, height]);
  useWheel(canvas, change);
  const middle = { x: size.width / 2, y: size.height / 2 };
  const bringIn = useCallback(
    (id: string) => {
      const card = latest.current.layout.cards.find(({ seen }) => seen.node.id === id);
      if (card) change((now) => broughtIn(now, card, latest.current.size));
    },
    [change],
  );
  return { view, size, fit, bringIn, moveTo: change, zoomBy: (steps) => change((now) => zoomed(now, STEP ** steps, middle)), full: () => change((now) => zoomed(now, 1 / now.zoom, middle)), ...useDrag(change) };
}
