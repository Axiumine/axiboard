// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The helpers the mirrors of testing/page-names use to define a module's page globals on a world's window (R23g):
// a value, a variable bound to the module's state (read and set by its bare name, as a classic script's `let`),
// and the module's own functions as accessors, so a stub a test assigns to a name reaches the module's calls.
import { byName } from '../must';

/** The object the names are defined on: the page's window, or the global object of a test's world. */
export type Target = Record<string, unknown>;

/** The page's window as a target. */
export const pageWindow = (): Target => byName(window);

/** Publishes `value` as the page global `name`. */
export function publishValue(target: Target, name: string, value: unknown): void {
  target[name] = value;
}

/** Publishes every entry of `values` as a page global of its name. */
export function publishValues(target: Target, values: Record<string, unknown>): void {
  for (const [name, value] of Object.entries(values)) target[name] = value;
}

/** Defines `name` as a page variable bound to the module's state (`get` and `set`). */
export function publishAccessor(target: Target, name: string, get: () => unknown, set?: (value: never) => void): void {
  // A setter that is not given is said all the same: defining a name again takes the old one's setter away.
  const descriptor: PropertyDescriptor = { configurable: true, enumerable: true, get };
  Object.assign(descriptor, { set });
  Reflect.defineProperty(target, name, descriptor);
}

/**
 * Publishes `name` as a page variable that scripts read and set by its bare name, as they did the `let` of a classic
 * script. `initial` gives its first value when it is first read.
 */
export function publishVariable(target: Target, name: string, initial: () => unknown): void {
  let value: unknown;
  let made = false;
  publishAccessor(
    target,
    name,
    () => {
      if (!made) {
        value = initial();
        made = true;
      }
      return value;
    },
    (next: unknown) => {
      value = next;
      made = true;
    },
  );
}

/**
 * Defines on `target` a property per name of `own` whose reads and writes are `own[name]`: assigning a stub to the
 * global name replaces the function the module calls, as the page global it was.
 */
export function defineOwnFunctions(target: object, own: object): void {
  const calls = byName(own);
  for (const name of Object.keys(calls)) {
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      get: () => calls[name],
      set: (value: unknown) => {
        calls[name] = value;
      },
    });
  }
}
