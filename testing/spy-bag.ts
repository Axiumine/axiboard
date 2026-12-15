// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A bag of spies for a vitest mock factory: every name read from it is a `vi.fn()`, the same one each time. A module
// that is only a table of calls to other modules (views/project-page/shell-page.ts, shell-calls.ts) is replaced by one
// bag, and a test asserts what each call forwards. `vi.resetAllMocks()` clears every spy of every bag.
import { vi } from 'vitest';
import type { Mock } from 'vitest';

export type SpyBag = Record<string, Mock>;

/**
 * A bag whose properties are created as they are read: `bag.render(1)` is a spy that recorded the call. A test may set a
 * property (to `undefined`, say, for a call a page can lack) and `delete` it to bring the spy back.
 */
export function spyBag(): SpyBag {
  const bag: SpyBag = {};
  return new Proxy(bag, {
    get(target, name) {
      if (typeof name !== 'string') return undefined;
      if (Object.hasOwn(target, name)) return target[name];
      const spy = vi.fn();
      Object.defineProperty(target, name, { value: spy, writable: true, configurable: true, enumerable: true });
      return spy;
    },
  });
}
