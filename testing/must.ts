// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a test asserts it just made: the value, or a failure that names what was missing (the lint rules forbid `!`).

/** The value, or an error saying what was missing. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`missing ${what}`);
  return value;
}

/** The element of the page with this id. */
export function byId(id: string): HTMLElement {
  return must(document.getElementById(id), `#${id}`);
}

/** The first element under `root` that matches the selector. */
export function first(root: ParentNode, selector: string): HTMLElement {
  return must(root.querySelector<HTMLElement>(selector), selector);
}
