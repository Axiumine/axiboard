// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The recorder of the project page's stand-ins (project-page.js): a function that writes the call in the page's log
// and answers what `fn` does (nothing without one).

/** A recorder over `log`, its arguments written by `fmt`. */
export function recorder(log: string[], fmt: (value: unknown) => string) {
  function rec(name: string): (...args: unknown[]) => void;
  function rec<A extends unknown[], R>(name: string, fn: (...args: A) => R): (...args: A) => R;
  function rec(name: string, fn?: (...args: unknown[]) => unknown) {
    return (...args: unknown[]): unknown => {
      log.push(`${name}(${args.map(fmt).join(', ')})`);
      return fn ? fn(...args) : undefined;
    };
  }
  return rec;
}
