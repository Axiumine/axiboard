// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Follows the pointer from a press on a handle until it is let go, for what is
// moved or resized by hand. The release may never come: a native menu, another
// window or a page inside the app can take the pointer away. The drag ends then
// too, at the first sign of it, so nothing is left held.
import { present } from '../../common/present';

export interface PointerDrag {
  /** The pointer is now this far from where it was pressed. */
  onMove: (dx: number, dy: number) => void;
  /** The drag is over: called once. It was not released where the pointer is when something else took the pointer away. */
  onEnd: (isReleased: boolean) => void;
}

/** What ends a drag, on the handle's window; the handle losing its capture does too. */
const ENDS = ['pointerup', 'pointercancel', 'blur'];

/** Returns what ends the drag by hand, as a key does. */
export function followPointer(handle: HTMLElement, press: PointerEvent, { onMove, onEnd }: PointerDrag): () => void {
  const win = present(handle.ownerDocument.defaultView, 'window of the handle');
  const move = (event: PointerEvent): void => {
    // No button is down any more: it was released where this page could not see it.
    if (event.buttons === 0) end();
    else onMove(event.clientX - press.clientX, event.clientY - press.clientY);
  };
  let isOver = false;
  // Letting go of the pointer brings more than one of these: the first takes them all away.
  const end = (event?: Event): void => {
    if (isOver) return;
    isOver = true;
    win.removeEventListener('pointermove', move);
    for (const type of ENDS) win.removeEventListener(type, end);
    handle.removeEventListener('lostpointercapture', end);
    onEnd(event?.type === 'pointerup');
  };
  // The pointer may already be gone: without the capture the drag follows what reaches the window.
  try {
    handle.setPointerCapture(press.pointerId);
  } catch {
    /* see above */
  }
  win.addEventListener('pointermove', move);
  for (const type of ENDS) win.addEventListener(type, end);
  handle.addEventListener('lostpointercapture', end);
  return () => {
    end();
  };
}
