// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of a dictation goes where the user drags it: it stays while they go
// elsewhere in the app, and may be over what they need.
import * as React from 'react';
import type { Corner } from './floating-place';
import { BAR } from './focused-field';
import { elementOf } from '../../ui/event-target';
import { present } from '../../../common/present';

/** Where it was dragged to, in the window it is in; null while it is where it opened. style.css keeps it inside. */
export function useDrag(view: Window): Corner | null {
  const [at, setAt] = React.useState<Corner | null>(null);
  React.useEffect(() => {
    /** From the corner of the bar to where it is held. */
    let held: Corner | null = null;
    const down = ({ target, clientX, clientY }: PointerEvent): void => {
      const pressed = present(elementOf(target), 'pressed element');
      const bar = pressed.closest('button') ? null : pressed.closest(`.${BAR}`);
      if (!bar) return;
      const { left, top } = bar.getBoundingClientRect();
      held = { left: clientX - left, top: clientY - top };
    };
    const move = ({ clientX, clientY }: PointerEvent): void => {
      if (held) setAt({ left: clientX - held.left, top: clientY - held.top });
    };
    const drop = (): void => {
      held = null;
    };
    // On the window, before the press is stopped for the rest of the page (focused-field.ts).
    view.addEventListener('pointerdown', down, true);
    view.addEventListener('pointermove', move, true);
    for (const type of ['pointerup', 'pointercancel'] as const) view.addEventListener(type, drop, true);
    return () => {
      view.removeEventListener('pointerdown', down, true);
      view.removeEventListener('pointermove', move, true);
      for (const type of ['pointerup', 'pointercancel'] as const) view.removeEventListener(type, drop, true);
    };
  }, [view]);
  return at;
}
