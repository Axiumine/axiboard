// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A bag of spies for a vitest mock factory: every name read from it is a `vi.fn()`, the same one each time. A module
// that is only a table of calls to other modules (views/project-page/shell-page.ts, shell-calls.ts) is replaced by one
// bag, and a test asserts what each call forwards. `vi.resetAllMocks()` clears every spy of every bag.
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { unchecked } from './stand-in';

export type SpyBag<K extends string = string> = Record<K, Mock>;

/**
 * A bag whose properties are created as they are read: `bag.render(1)` is a spy that recorded the call. The names a test uses
 * are given, so reading one is a `Mock` for the compiler (an index signature would make each one possibly undefined). A
 * name not given still works at run time. A test may replace a property and `Reflect.deleteProperty` it to bring the spy back.
 */
export function spyBag<K extends string>(...names: K[]): SpyBag<K> {
  const bag: Record<string, Mock> = {};
  for (const name of names) Object.defineProperty(bag, name, { value: vi.fn(), writable: true, configurable: true, enumerable: true });
  return unchecked<SpyBag<K>>(
    new Proxy(bag, {
      get(target, name) {
        if (typeof name !== 'string') return undefined;
        if (Object.hasOwn(target, name)) return Reflect.get(target, name);
        const spy = vi.fn();
        Object.defineProperty(target, name, { value: spy, writable: true, configurable: true, enumerable: true });
        return spy;
      },
    }),
  );
}
