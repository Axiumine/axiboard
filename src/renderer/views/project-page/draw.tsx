// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A draw of a project page view (renderOverview, renderSettings, renderPlanTab):
// the same live tree drawn again, so its elements stay (focus, scroll, an open inline edit), while
// what a new tree would start afresh does so at each draw. A render function gives its draw's
// number through <DrawContext>; a component keeps per-draw state with useDrawState / useDrawRef
// (back to their first value at a new draw) and runs per-draw work in an effect on useDraw().
// Outside a draw (an element a builder returns) the number never changes: plain state.
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';

export const DrawContext = createContext(0);

/** The number of the draw this element is part of. */
export function useDraw(): number {
  return useContext(DrawContext);
}

// (A state that is itself a function is taken for what makes it, as React's own state does.)
const isMaker = <T,>(init: T | (() => T)): init is () => T => typeof init === 'function';
const isUpdate = <T,>(next: SetStateAction<T>): next is (value: T) => T => typeof next === 'function';
const first = <T,>(init: T | (() => T)): T => (isMaker(init) ? init() : init);

/** State that starts again from `init` at each new draw, as it did in a new tree. */
export function useDrawState<T>(init: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const draw = useDraw();
  const [box, setBox] = useState(() => ({ draw, value: first(init) }));
  let current = box;
  if (box.draw !== draw) {
    current = { draw, value: first(init) };
    setBox(current);
  }
  const set = useCallback<Dispatch<SetStateAction<T>>>((next) => {
    setBox((prev) => ({ draw: prev.draw, value: isUpdate(next) ? next(prev.value) : next }));
  }, []);
  return [current.value, set];
}

/** A ref that holds `init` again at each new draw. */
export function useDrawRef<T>(init: T): RefObject<T> {
  const draw = useDraw();
  const ref = useRef(init);
  const at = useRef(draw);
  if (at.current !== draw) {
    at.current = draw;
    ref.current = init;
  }
  return ref;
}

/**
 * At each draw, put `value` in the field's `prop` (its value, its tick), as a new field had it: React's
 * defaultValue and defaultChecked only start a field, and the same field stays from one draw to the next.
 */
export function useDrawField<K extends 'value' | 'checked'>(field: { current: HTMLInputElement | null }, prop: K, value: HTMLInputElement[K]): void {
  const draw = useDraw();
  useLayoutEffect(() => {
    const el = field.current;
    if (el && el[prop] !== value) el[prop] = value;
  }, [draw]); // eslint-disable-line react-hooks/exhaustive-deps -- at each draw only: between two, the field is as the user left it
}
