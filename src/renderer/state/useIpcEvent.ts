// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Subscribe a component to a main-process event through window.api.onX:
//   useIpcEvent(window.api.onSessionStates, (states) => ...)
// It subscribes on mount and unsubscribes on unmount. Most onX of the preload
// still return nothing (C1 makes them return an unsubscribe): then the
// listener stays registered but stops calling the handler once unmounted.
// The latest handler is always the one called, without re-subscribing.
import { useEffect, useLayoutEffect, useRef } from 'react';

export type IpcUnsubscribe = () => void;
/** An onX of the preload: what it answers is its unsubscribe, or nothing. */
export type IpcSubscribe<A extends unknown[]> = (callback: (...args: A) => void) => unknown;

const isUnsubscribe = (off: unknown): off is IpcUnsubscribe => typeof off === 'function';

export function useIpcEvent<A extends unknown[]>(subscribe: IpcSubscribe<A> | undefined | null, handler: (...args: A) => void): void {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (typeof subscribe !== 'function') return undefined;
    let active = true;
    const off = subscribe((...args: A) => {
      if (active) latest.current(...args);
    });
    return () => {
      active = false;
      if (isUnsubscribe(off)) off();
    };
  }, [subscribe]);
}
