// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wheel and the trackpad over the map: they move it, and with Ctrl or Cmd (a pinch on a trackpad) bring it closer.
import { useEffect, useRef, type RefObject } from 'react';

import type { Wheel } from './wheel';

export function useWheel(over: RefObject<unknown>, wheel: Wheel): void {
  const latest = useRef(wheel);
  useEffect(() => {
    latest.current = wheel;
  });
  useEffect(() => {
    const element = over.current as HTMLElement | null;
    if (!element) return;
    const turn = (event: WheelEvent) => {
      // Else the browser would scroll or zoom the whole page.
      event.preventDefault();
      if (!event.ctrlKey && !event.metaKey) return latest.current.pan(-event.deltaX, -event.deltaY);
      const box = element.getBoundingClientRect();
      latest.current.zoom(Math.exp(-event.deltaY / 220), { x: event.clientX - box.left, y: event.clientY - box.top });
    };
    element.addEventListener('wheel', turn, { passive: false });
    return () => element.removeEventListener('wheel', turn);
  }, [over]);
}
