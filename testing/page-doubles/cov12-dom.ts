// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small helpers of the renderer's coverage tests: a value a test needs to be there, and DOM built from markup the
// parser reads (the lint rules forbid innerHTML and insertAdjacentHTML with a variable).

/** `value` itself, or a thrown error naming `what`: a test reads an element the page must have drawn. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

/** The nodes of `markup`, parsed as the body of a page. */
export function domNodes(markup: string): ChildNode[] {
  return Array.from(new DOMParser().parseFromString(markup, 'text/html').body.childNodes);
}
