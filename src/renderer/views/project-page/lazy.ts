// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A function of another module, called when it is used: `lazy(() => projectHelpers().findTreeProject)`.
// The getter runs at each call, so nothing imported is read when a module loads, and the getter's
// type is checked against the declared one.
// A leaf module on purpose: shell-page.ts, tabs-page.ts, shell-calls.ts and tabs-calls.ts all use it.
export type AnyFn = (...args: never[]) => unknown;

/** For a method of an object, which is not to be taken off it: `call` asks for the object and calls the method on it. Only the type is given here. */
export function method<F extends AnyFn>(call: F): F {
  return call;
}

export function lazy<F extends AnyFn>(get: () => F): F;
export function lazy(get: () => AnyFn): (...args: unknown[]) => unknown {
  return (...args) => {
    return Reflect.apply(get(), undefined, args) as unknown;
  };
}
