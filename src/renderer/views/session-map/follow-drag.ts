// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pointer followed while its button is down, wherever it goes. It is not captured, as ui/follow-pointer.ts does: a click
// of a captured pointer is the map's, and would not say on which card it was.

const ENDS = ['pointerup', 'pointercancel', 'blur'];

export function followDrag(onMove: (event: PointerEvent) => void): void {
  const end = (): void => {
    window.removeEventListener('pointermove', move);
    for (const type of ENDS) window.removeEventListener(type, end);
  };
  const move = (event: PointerEvent): void => {
    // Released where this page could not see it.
    if (event.buttons === 0) end();
    else onMove(event);
  };
  window.addEventListener('pointermove', move);
  for (const type of ENDS) window.addEventListener(type, end);
}
