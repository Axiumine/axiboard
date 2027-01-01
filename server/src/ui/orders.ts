// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a target asks of a view ("focusOn": a new entry, a commit to open, a tab, a phase) is done once. The history
// keeps the target, so a view that comes back to it, as by Back, finds it done and starts nothing; a button pressed
// again gives another.
import { useEffect, useRef } from 'react';
import type { ViewTarget } from './contract';

/** By focusOn, the keys of what was done. */
const done = new WeakMap<object, Set<string>>();

/** Whether what is asked under `key` is to be done now: true once for each target that asks it. */
export function takeOrder(focusOn: ViewTarget['focusOn'], key: string): boolean {
  if (focusOn?.[key] === undefined) return false;
  const keys = done.get(focusOn) ?? new Set<string>();
  if (keys.has(key)) return false;
  done.set(focusOn, keys.add(key));
  return true;
}

/** The same for what waits for what the view reads: `act` runs once, when `ready`, with the value and all that is asked. */
export function useOrder(focusOn: ViewTarget['focusOn'], key: string, ready: boolean, act: (value: string, asked: Readonly<Record<string, string>>) => void): void {
  const latest = useRef(act);
  latest.current = act;
  useEffect(() => {
    if (focusOn && ready && takeOrder(focusOn, key)) latest.current(String(focusOn[key]), focusOn);
  }, [focusOn, key, ready]);
}
