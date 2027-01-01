// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another part asked a view to do as it opens (target.focusOn), done once: coming back to that place later does
// not do it again.
//
//   useAskedOnce(target.focusOn, 'tab', true, (tab) => show(tab));
import { useEffect, useRef } from 'react';
import type { ViewTarget } from './contract';

const done = new WeakSet<object>();

/** `ready` once the view has read what doing it needs. */
export function useAskedOnce(focusOn: ViewTarget['focusOn'], key: string, ready: boolean, act: (value: string) => void): void {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    const value = focusOn?.[key];
    if (!focusOn || value === undefined || !ready || done.has(focusOn)) return;
    done.add(focusOn);
    latest.current(value);
  }, [focusOn, key, ready]);
}
