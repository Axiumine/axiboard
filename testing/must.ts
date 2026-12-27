// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests that read an element of a list or a record they know is there: it hands back the value, or stops the
// test with a plain message, so no `!`, no `as` and no guard that a lint rule calls needless is needed.

/** `value`, or an Error naming what was not there. */
export function must<T>(value: T | null | undefined, what = 'a value the test needs'): T {
  if (value === undefined || value === null) throw new Error(`${what} is missing`);
  return value;
}

/** A handler React gave a DOM element it drew (`onClick`, `onInput`, `ref`...), for a test that calls it by hand. */
export function reactHandler(el: Element, name: string): (...args: unknown[]) => unknown {
  const entry = Object.entries(el).find(([key]) => key.startsWith('__reactProps'));
  const props = must(entry, 'the React props of the element')[1] as Record<string, (...args: unknown[]) => unknown>;
  return must(props[name], `the ${name} handler of the element`);
}

/** Argument `arg` of call `call` of a mock, for a test that checks what a method was given. */
export function callArg(fn: { mock: { calls: unknown[][] } }, call: number, arg: number): unknown {
  return must(fn.mock.calls[call], `call ${call} of the mock`)[arg];
}

/** The element of the page with this id. */
export function byId(id: string): HTMLElement {
  return must(document.getElementById(id), `#${id}`);
}

/** The first element under `root` that matches the selector. */
export function first(root: ParentNode, selector: string): HTMLElement {
  return must(root.querySelector<HTMLElement>(selector), selector);
}

/** The calls of a mock, their arguments unknown (a bare `vi.fn()` types them any). */
export function callsOf(fn: { mock: { calls: unknown[][] } }): unknown[][] {
  return fn.mock.calls;
}

/** `holder[name](...args)`: a function held under a name that no type declares (a page's global, an element's handler). */
export function invoke(holder: object, name: string, ...args: unknown[]): unknown {
  const held: unknown = Reflect.get(holder, name);
  if (typeof held !== 'function') throw new TypeError(`${name} is not a function`);
  return Reflect.apply(held, holder, args);
}

/** `value` as an instance of `type`, or an Error saying it is none. */
export function instance<T>(value: unknown, type: abstract new () => T): T {
  if (!(value instanceof type)) throw new Error(`not a ${type.name}`);
  return value;
}

/** `target`'s members read and written by name: a page's window, the global object of a test's world, a prototype. */
export function byName(target: object): Record<string, unknown>;
export function byName(target: object): object {
  return target;
}

/** `value`, which must be a function, as one a test calls, its answer unknown. */
export function callable(value: unknown): (...args: unknown[]) => unknown {
  if (typeof value !== 'function') throw new Error('not a function');
  return function (this: unknown, ...args: unknown[]): unknown {
    return Reflect.apply(value, this, args);
  };
}

/** The names of `record`'s members, typed as such (Object.keys says `string[]`). */
export function keysOf<T extends object>(record: T): (keyof T & string)[];
export function keysOf(record: object): string[] {
  return Object.keys(record);
}

/** `target`'s members as functions by name, for a test that spies on a module's export: what a test names is one. */
export function functionsOf(target: object): Record<string, (...args: never[]) => unknown>;
export function functionsOf(target: object): object {
  return target;
}
