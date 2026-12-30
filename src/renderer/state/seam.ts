// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a module calls of the modules above it, which import it: given once, by app/wire, before any install runs, and
// read at each use. A small module holds each one, so that neither side imports the other.
import { lateBound } from './late-bound';

/** What is used, and the function that gives it; used before it is given, it throws, naming `what`. */
export function seam<T extends object>(what: string): [used: T, give: (given: T) => void] {
  let held: T | null = null;
  const used = lateBound<T>(() => {
    if (!held) throw new ReferenceError(`${what} is not wired`);
    return held;
  });
  return [
    used,
    (given) => {
      held = given;
    },
  ];
}
