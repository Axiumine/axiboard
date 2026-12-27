// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A main process that says things to a view under test: who listens, and a way to tell them inside React's act.
import { act } from 'react';

/** Does it inside act, then lets the promises it started settle. */
export const settle = (does: () => unknown = () => {}) =>
  act(async () => {
    does();
    for (let wait = 0; wait < 10; wait++) await Promise.resolve();
  });

/** Something the main process says: who listens to it, and a way to say it. */
export function said<T>() {
  const callbacks = new Set<(value: T) => void>();
  return {
    on: (callback: (value: T) => void) => {
      callbacks.add(callback);
      return () => {
        callbacks.delete(callback);
      };
    },
    tell: (value: T) =>
      settle(() => {
        for (const callback of callbacks) callback(value);
      }),
  };
}
