// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small helpers the component tests share: a value that must be there, and DOM from a markup string without innerHTML.
import { unchecked } from './stand-in';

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
  return unchecked<Tuple<T, N>>(list.slice(0, count));
}

/** The item of `list` (an array, a collection) at `index`, a negative one counted from the end, which the test knows is there. */
export function nth<T>(list: ArrayLike<T>, index: number): T {
  return must(list[index < 0 ? list.length + index : index], `item ${index}`);
}

/** The element `selector` finds under `root`, as an HTMLElement; a missing one fails the test. */
export function query(root: ParentNode, selector: string): HTMLElement {
  return queryOf(root, selector, HTMLElement);
}

/** The element `selector` finds under `root`, which must be an instance of `type`. */
export function queryOf<T extends Element>(root: ParentNode, selector: string, type: abstract new () => T): T {
  const found = must(root.querySelector(selector), selector);
  if (!(found instanceof type)) throw new Error(`${selector} is not a ${type.name}`);
  return found;
}

/** `html` parsed and made the content of `el` (a test page's markup). */
export function setHtml(el: Element, html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  el.replaceChildren(...Array.from(parsed.body.childNodes));
}

/**
 * `html` set as `element.innerHTML`, parsed there as the page parses it (a table row stays one in a table), where setHtml
 * parses it as a body: for markup that the test, a golden or the app's own functions wrote, to read it back as a tree.
 */
export function setInnerHtml<T extends { innerHTML: string }>(element: T, html: string): T {
  // eslint-disable-next-line no-unsanitized/property -- markup of the test, of a golden or of the app's own functions, in a document of the test
  element.innerHTML = html;
  return element;
}

/** A promise and the function that settles it, for a test that decides when an answer arrives. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  const settle: { resolve: (value: T) => void } = { resolve: () => undefined };
  const promise = new Promise<T>((resolve) => {
    settle.resolve = resolve;
  });
  return { promise, resolve: (value) => settle.resolve(value) };
}
