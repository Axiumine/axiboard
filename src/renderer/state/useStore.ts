// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// React reads of bridged state: each re-renders when the state changes.
import { useSyncExternalStore } from 'react';
import type { Observable } from './observable';
import type { ObservableValue } from './observable';

/** Re-render on every change of `source`; returns its version. */
export function useObservable(source: Observable): number {
  return useSyncExternalStore(
    (listener) => source.subscribe(listener),
    () => source.getVersion(),
    () => source.getVersion(),
  );
}

/** The current value of an ObservableValue, re-rendering when it changes. */
export function useValue<T>(value: ObservableValue<T>): T {
  return useSyncExternalStore(
    (listener) => value.subscribe(listener),
    () => value.get(),
    () => value.get(),
  );
}

/**
 * A legacy value read through a getter (app/legacy.ts), re-read whenever
 * `source` changes (a Signals name, the sessionMap...). The getter's result
 * must be stable between changes (a primitive, or the same object).
 */
export function useLegacy<T>(source: Observable, read: () => T): T {
  return useSyncExternalStore((listener) => source.subscribe(listener), read, read);
}
