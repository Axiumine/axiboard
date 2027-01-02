// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A value outside React that React follows: what a function may change from anywhere, as a dialog asked by an event.
import { useSyncExternalStore } from 'react';
import type { Link } from '../link/link';

export interface Store<T> {
  readonly get: () => T;
  readonly set: (next: (was: T) => T) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      const made = next(value);
      if (Object.is(made, value)) return;
      value = made;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const useStore = <T>(store: Store<T>): T => useSyncExternalStore(store.subscribe, store.get);

/** One value for each engine, made the first time it is asked for and kept for as long as the engine is. */
export function perLink<T extends object>(make: (link: Link) => T): (link: Link) => T {
  const engines = new WeakMap<Link, T>();
  return (link) => {
    const known = engines.get(link);
    if (known) return known;
    const made = make(link);
    engines.set(link, made);
    return made;
  };
}
