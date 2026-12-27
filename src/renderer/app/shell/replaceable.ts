// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A page function other modules wrap or replace (R23c, card part d): the
// Session Overview wraps showSession, a session window replaces showSession and
// launchNewSession, a project window relays openSession, showSession and
// launchNewSession to the main window. They did it by assigning the page global
// at DOMContentLoaded, and every caller found the new one by its bare name.
// Here the module that owns the function keeps the chain: its callers call
// `call`, which runs the current one; `wrap` puts a wrapper around it; and the
// page global of the tests (testing/page-names) is the chain itself, over
// `current` and `wrap`: reading gives the current function, an assignment
// replaces it.

type AnyFunction = (...args: never[]) => unknown;

export interface ReplaceableFunction<F extends AnyFunction> {
  /** Runs the current function of the chain. */
  readonly call: F;
  /** From now on every caller goes through `wrap(current)`. */
  wrap(wrap: (current: F) => F): void;
  /** The current function of the chain (the one `call` runs now), without going through the window. */
  current(): F;
}

export function replaceable<F extends AnyFunction>(base: F): ReplaceableFunction<F> {
  let current = base;
  // A function of the same signature that runs whatever is current, with no `this`.
  const call = new Proxy<F>(base, { apply: (_target, _self: unknown, args: unknown[]): unknown => Reflect.apply(current, undefined, args) });
  return {
    call,
    wrap(wrap) {
      current = wrap(current);
    },
    current: () => current,
  };
}
