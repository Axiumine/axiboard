// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small helpers of the coverage tests of the Web and Worktrees views: a value that must be there (a test may not use a
// non-null assertion) and an element the page must hold.

/** The value, or a failure that says what the test expected to find. */
export function must<T>(value: T | null | undefined, what = 'a value'): T {
  if (value === null || value === undefined) throw new Error(`Expected ${what}`);
  return value;
}

/** The first element of `root` that `selector` matches; a failure when there is none. */
export function pick(selector: string, root: ParentNode = document): HTMLElement {
  const found = root.querySelector(selector);
  if (!(found instanceof HTMLElement)) throw new Error(`Expected an element for ${selector}`);
  return found;
}

/** Like `pick`, for an element of the class `type` (HTMLButtonElement, HTMLInputElement...). */
export function pickOf<E extends HTMLElement>(type: new () => E, selector: string, root: ParentNode = document): E {
  const found = pick(selector, root);
  if (!(found instanceof type)) throw new Error(`Expected ${selector} to be a ${type.name}`);
  return found;
}
