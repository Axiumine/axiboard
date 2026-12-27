// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The wrappers of the handlers that answer a failure instead of throwing it: it is logged and
// given back as { error }. Moved from main.ts unchanged.

import { messageIn } from '../../common/unknown-values';

export function createGuarded(log: { error: (...args: unknown[]) => void }) {
  function guarded<A extends unknown[]>(fn: (...args: A) => unknown) {
    return async (_event: unknown, ...args: A) => {
      try {
        return await fn(...args);
      } catch (err) {
        log.error('[projects]', err);
        return { error: messageIn(err) };
      }
    };
  }

  /** guarded, for a handler that needs the window that asked (a dialog's parent). */
  function guardedEvent<E, A extends unknown[]>(fn: (event: E, ...args: A) => unknown) {
    return async (event: E, ...args: A) => {
      try {
        return await fn(event, ...args);
      } catch (err) {
        log.error('[projects]', err);
        return { error: messageIn(err) };
      }
    };
  }

  return { guarded, guardedEvent };
}
