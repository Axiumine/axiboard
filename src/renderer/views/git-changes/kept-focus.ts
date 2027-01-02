// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The focus in the Changes outlives the view: the page draws itself again at every change of a session, and the History
// draws the Changes in it a moment later, when nobody looks for what had the focus any more. So the new view takes it
// back by itself, by the id of what had it, unless the focus is somewhere else by then.
import { useLayoutEffect, useRef } from 'react';
import type { FocusEvent, RefObject } from 'react';

let held: { projectId: string; element: Element } | null = null;

interface KeptFocus {
  ref: RefObject<HTMLElement | null>;
  onFocus: (event: FocusEvent) => void;
  onBlur: (event: FocusEvent) => void;
}

/** For the element the view is in. */
export function useKeptFocus(projectId: string): KeptFocus {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const view = ref.current;
    if (!view || held?.projectId !== projectId || held.element.isConnected || view.ownerDocument.activeElement !== view.ownerDocument.body) return;
    view.querySelector<HTMLElement>(`#${CSS.escape(held.element.id)}`)?.focus();
  });
  return {
    ref,
    onFocus: ({ target }) => {
      held = target.id ? { projectId, element: target } : null;
    },
    onBlur: ({ target, relatedTarget }) => {
      if (relatedTarget) held = null;
      // Once it is known whether the focus went away or what had it did. In another window or app, it is still there.
      queueMicrotask(() => {
        if (held?.element === target && target.isConnected && target.ownerDocument.activeElement !== target) held = null;
      });
    },
  };
}
