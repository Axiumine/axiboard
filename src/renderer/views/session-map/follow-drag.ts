// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pointer followed while its button is down, wherever it goes. It is not captured, as ui/follow-pointer.ts does: a click
// of a captured pointer is the map's, and would not say on which card it was.

import { present } from '../../../common/present';

const ENDS = ['pointerup', 'pointercancel', 'blur'];

/** `held`: what the pointer went down on, in whichever window it is. */
export function followDrag(held: Element, onMove: (event: PointerEvent) => void): void {
  const page = present(held.ownerDocument.defaultView, 'window of the map');
  const end = (): void => {
    page.removeEventListener('pointermove', move);
    for (const type of ENDS) page.removeEventListener(type, end);
  };
  const move = (event: PointerEvent): void => {
    // Released where this page could not see it.
    if (event.buttons === 0) end();
    else onMove(event);
  };
  page.addEventListener('pointermove', move);
  for (const type of ENDS) page.addEventListener(type, end);
}
