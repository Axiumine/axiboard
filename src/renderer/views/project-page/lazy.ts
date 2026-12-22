// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A function of another module, called when it is used: `lazy(() => projectHelpers().findTreeProject)`.
// The getter runs at each call, so nothing imported is read when a module loads (the project page's
// modules import each other in a cycle), and the getter's type is checked against the declared one.
// A leaf module on purpose: shell-page.ts, tabs-page.ts, shell-calls.ts and tabs-calls.ts all use it.
export type AnyFn = (...args: never[]) => unknown;

export function lazy<F extends AnyFn>(get: () => F): F;
export function lazy(get: () => AnyFn): (...args: unknown[]) => unknown {
  return (...args) => {
    const result: unknown = Reflect.apply(get(), undefined, args);
    return result;
  };
}
