// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lookups for the renderer's component tests that throw, with what was looked for, instead of returning null: a test
// reads the element it drives or the entry it expects without a non-null assertion (which lint forbids).

/** `value`, or an error naming `what` when it is null or undefined. */
export function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`);
  return value;
}

/** The first element of `root` that matches `selector`; an error when there is none. */
export function pick(root: ParentNode, selector: string): HTMLElement {
  return must(root.querySelector<HTMLElement>(selector), selector);
}

/** The first element of `root` that matches `selector`, as an instance of `type` (HTMLInputElement...); an error when there is none or it is another kind. */
export function pickOf<T extends Element>(root: ParentNode, selector: string, type: abstract new (...args: never[]) => T): T {
  const found = must(root.querySelector(selector), selector);
  if (!(found instanceof type)) throw new Error(`${selector} is not a ${type.name}`);
  return found;
}

/** `html` parsed and put in `parent` in place of what it holds: a test's markup, which lint only lets an innerHTML take as a literal. */
export function setHtml(parent: Element, html: string): void {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  parent.replaceChildren(...Array.from(parsed.body.childNodes));
}
