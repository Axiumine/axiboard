// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An object that takes any call it has nothing for: src/main tells a window or a session of Electron many things that mean
// nothing with no display.

/** What is not on `target` is a function that does nothing. */
export function lenient<T extends object>(target: T): T {
  return new Proxy(target, {
    get(object, key, receiver: unknown): unknown {
      // `then` stays missing: a promise would take the object for one of its own.
      if (key in object || typeof key === 'symbol' || key === 'then') {
        const value: unknown = Reflect.get(object, key, receiver);
        return value;
      }
      return () => undefined;
    },
  });
}

/** A thing that is only on a computer with a desktop. */
export function notOnAServer(what: string): Error {
  return new Error(`${what}: not on a server`);
}
