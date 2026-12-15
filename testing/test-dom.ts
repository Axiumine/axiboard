// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// DOM helpers for the renderer's tests: an element of a given type that must be there, and markup put into an element
// without innerHTML.
import { must } from './must';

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

/** A promise and the function that settles it, for a test that decides when an answer arrives. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  const settle: { resolve: (value: T) => void } = { resolve: () => undefined };
  const promise = new Promise<T>(resolve => { settle.resolve = resolve; });
  return { promise, resolve: value => settle.resolve(value) };
}
