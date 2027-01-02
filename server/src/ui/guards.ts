// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a yes is not to be taken yet, as on the desktop: just after what it answers changed, while the end of what it says
// was never on screen, and while it cannot be seen at all.
import type { Renderable, ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type RefObject } from 'react';

/** Said where a yes is not taken because what it allows cannot be seen. */
export const TOO_SMALL = 'That yes is not taken: the window is too small to show what it allows. Make it larger.';

/** The wait after the lists of what waits moved, and after a question of Axiboard's came. */
const SETTLE_MS = 1000;

/** How often it is looked at whether the end of a long text is on screen. */
const LOOK_MS = 100;

/** False until `layout` has been the same for `ms`: a key already on its way must not answer what just came under it. */
export function useSettled(layout: string, ms = SETTLE_MS): boolean {
  const [state, setState] = useState({ layout, settled: false });
  // Before anything is drawn, also when the layout is one it was before.
  if (state.layout !== layout) setState({ layout, settled: false });
  useEffect(() => {
    const timer = setTimeout(() => setState({ layout, settled: true }), ms);
    return () => clearTimeout(timer);
  }, [layout, ms]);
  return state.layout === layout && state.settled;
}

/**
 * Wraps the keys that answer what `key` names. A press that follows another by a moment, on something else that slid
 * under it, does nothing: for a no too, which does not wait as a yes does.
 */
export function useOneAnswer(key: string): (answer: () => void) => () => void {
  const last = useRef({ key: '', at: 0 });
  return (answer) => () => {
    if (last.current.key !== key && Date.now() - last.current.at < SETTLE_MS) return;
    last.current = { key, at: Date.now() };
    answer();
  };
}

const within = (part: Renderable, around: Renderable): boolean => part.x >= around.x && part.y >= around.y && part.x + part.width <= around.x + around.width && part.y + part.height <= around.y + around.height;

/**
 * Whether all of it is on screen, at least `rows` high: within the window and within every box that holds it, as a box
 * too small for it cuts it. Before it is laid out it has no size, and shows nothing.
 */
export function inSight(part: Renderable | null, rows = 1): boolean {
  if (part === null || part.width < 1 || part.height < rows) return false;
  for (let around = part.parent; around; around = around.parent) if (!within(part, around)) return false;
  return true;
}

/** Whether what the box scrolls can be looked at: it has a row to show it in, and all of it is on screen. */
export const canBeRead = (box: ScrollBoxRenderable | null): boolean => box !== null && box.viewport.height > 0 && inSight(box);

/** Whether the end of what the box scrolls is on screen. */
export const atEnd = (box: ScrollBoxRenderable | null): boolean => box !== null && canBeRead(box) && box.scrollTop + box.viewport.height >= box.scrollHeight;

/** True once the end of what `box` scrolls was on screen. `key` names what it shows. */
export function useReadToEnd(box: RefObject<ScrollBoxRenderable | null>, key: string): boolean {
  const [read, setRead] = useState<string | null>(null);
  useEffect(() => {
    const look = (): void => {
      if (atEnd(box.current)) setRead(key);
    };
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [box, key]);
  return read === key;
}
