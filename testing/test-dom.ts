// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small helpers the component tests share: a value that must be there, and DOM from a markup string without innerHTML.

/** `value`, or a failure that says what the test expected to find. */
export function must<T>(value: T | null | undefined, what = 'the value'): T {
  if (value === null || value === undefined) throw new Error(`${what} is missing`);
  return value;
}

/** The nodes `markup` parses to (scripts stay inert: it is parsed in a document of its own). */
export function markupNodes(markup: string): Node[] {
  const parsed = new DOMParser().parseFromString(`<body>${markup}</body>`, 'text/html');
  return [...parsed.body.childNodes].map((node) => document.importNode(node, true));
}

/** Put the elements of `markup` in `parent`, in place of what it held. */
export function fillWith(parent: Element, markup: string): void {
  parent.replaceChildren(...markupNodes(markup));
}
