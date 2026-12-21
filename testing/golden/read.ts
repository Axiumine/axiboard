// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a golden scenario reads of a value the page hands it: looked at, and a failed scenario where it is not that.
// The page lives in a jsdom window of its own, so nothing here asks `instanceof` of its classes.
/// <reference lib="dom" />
import { isList, isObject } from '../../src/common/unknown-values';

export type Json = Record<string, unknown>;

/** `value` itself, when it is an object. */
export function json(value: unknown): Json {
  if (!isObject(value)) throw new TypeError(`not an object: ${String(value)}`);
  return value;
}

/** `value` itself when it is an object, null when there is nothing. */
export function jsonOrNull(value: unknown): Json | null {
  return value === null || value === undefined ? null : json(value);
}

const isJsonList = (value: unknown): value is Json[] => isList(value) && value.every(isObject);

/** `value` itself, when it is a list of objects. */
export function jsonList(value: unknown): Json[] {
  if (!isJsonList(value)) throw new TypeError(`not a list of objects: ${String(value)}`);
  return value;
}

export const isNodeLike = (value: unknown): value is Element => isObject(value) && typeof value.nodeType === 'number';

const isElement = (value: unknown): value is HTMLElement => isObject(value) && value.nodeType === 1;

/** `value` itself, when it is an element. */
export function element(value: unknown): HTMLElement {
  if (!isElement(value)) throw new TypeError(`not an element: ${String(value)}`);
  return value;
}

const isData = (value: unknown): value is Record<string, string | undefined> => isObject(value) && Object.values(value).every(held => typeof held === 'string');

/** The data attributes of an element, by their names in `dataset`. */
export function dataOf(el: object): Record<string, string | undefined> {
  const data: unknown = Reflect.get(el, 'dataset');
  return isData(data) ? data : {};
}

export const isIterable = (value: unknown): value is Iterable<unknown, unknown, unknown> => isObject(value) && Symbol.iterator in value;

/** Calls `target[name]` on `target`: a function the page's scripts or a scenario put there. */
export function callPage(target: object, name: string, ...args: unknown[]): unknown {
  const fn: unknown = Reflect.get(target, name);
  if (typeof fn !== 'function') throw new TypeError(`${name} is not a function`);
  const result: unknown = Reflect.apply(fn, target, args);
  return result;
}

/** `value` itself, when it is a list (of this window or of the page). */
export function list(value: unknown): unknown[] {
  if (!isList(value)) throw new TypeError(`not a list: ${String(value)}`);
  return value;
}

/** Calls `fn`, a function the page holds, with no `this`. */
export function invoke(fn: unknown, ...args: unknown[]): unknown {
  if (typeof fn !== 'function') throw new TypeError(`not a function: ${String(fn)}`);
  const result: unknown = Reflect.apply(fn, undefined, args);
  return result;
}

/** A Map or a Set of this window: what a golden writes as the list of its entries. */
export const isCollection = (value: unknown): value is Iterable<unknown, unknown, unknown> => value instanceof Map || value instanceof Set;

/** A copy of `value` as JSON keeps it, null for what is not there. */
export function copyOf(value: unknown): unknown {
  const copy: unknown = JSON.parse(JSON.stringify(value ?? null));
  return copy;
}

/** What `code` gives in the page. */
export function evaluate(page: Window & typeof globalThis, code: string): unknown {
  const value: unknown = page.eval(code);
  return value;
}

/** The page's global function `name`, to call with no `this`; a scenario that names one the page lacks fails. */
export function pageFunction(page: object, name: string): (...args: unknown[]) => unknown {
  const fn: unknown = Reflect.get(page, name);
  if (typeof fn !== 'function') throw new Error(`fixtures: the page has no ${name}`);
  return (...args) => invoke(fn, ...args);
}

/** A view of the page a scenario types into with `edit`. */
export function editableView(value: unknown): { edit(text: string): void } {
  const view = json(value);
  return { edit: (text) => { callPage(view, 'edit', text); } };
}

/** The classic script that puts the islands' `names` on a page: what testing/r20a-islands-classic.js gives. */
export function globalsScript(islands: unknown, names: string[]): string {
  const code = callPage(json(islands), 'r20aGlobalsScript', names);
  if (typeof code !== 'string') throw new TypeError('no globals script');
  return code;
}
