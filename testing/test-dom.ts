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

type Tuple<T, N extends number, R extends T[] = []> = R['length'] extends N ? R : Tuple<T, N, [T, ...R]>;

/** The first `count` items of `list` as a tuple, so that destructuring them gives no `undefined`; fails when there are fewer. */
export function exactly<T, N extends number>(count: N, list: readonly T[]): Tuple<T, N> {
  if (list.length < count) throw new Error(`expected ${count} items, found ${list.length}`);
  return list.slice(0, count) as Tuple<T, N>;
}

/** The item of `list` (an array, a collection) at `index`, a negative one counted from the end, which the test knows is there. */
export function nth<T>(list: ArrayLike<T>, index: number): T {
  return must(list[index < 0 ? list.length + index : index], `item ${index}`);
}
