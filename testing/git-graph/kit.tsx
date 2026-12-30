// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's tests need more than once, typed: an element looked up with its class, a call with what a
// signature does not allow, the golden harness and the seam of a module's page dependencies.
/// <reference types="node" />
import { createRequire } from 'node:module';
import { narrowed } from '../../src/common/narrow';
import { fieldOf } from '../../src/common/unknown-values';
import type { Golden } from '../../src/renderer/views/git-graph/golden-drive';
import { must } from '../must';

const require = createRequire(import.meta.url);

/** testing/golden/index.js, as far as these tests use it. */
export interface GoldenHarness extends Golden {
  matchGolden(name: string, value: unknown, opts?: { dir?: string }): unknown;
  normalizeHtml(node: Node | string, opts?: object): string;
  /** What to say when the harness's packages are not installed; '' when they are. */
  missingDeps(names?: string[]): string;
}

/** testing/page-deps.js: a module's pageDeps bound to where a test keeps its stubs. */
interface PageSeam {
  bindPageDeps(deps: object, source?: () => unknown): () => void;
  pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
}

const holds = (value: unknown, name: string): boolean => typeof value === 'object' && value !== null && name in value;
const isHarness = (value: unknown): value is GoldenHarness => holds(value, 'matchGolden');
const isSeam = (value: unknown): value is PageSeam => holds(value, 'bindPageDeps');

export const golden = narrowed(require('../golden/index.js'), isHarness, 'the golden harness');
export const { bindPageDeps, pageLacking } = narrowed(require('../page-deps.js'), isSeam, 'the page seam');

/** `fn` called with what its signature does not allow: the tests of malformed input. */
export function callLoosely(fn: (...args: never[]) => unknown, ...args: unknown[]): unknown {
  return Reflect.apply(fn, undefined, args);
}

/** `holder[name](...args)`, for a function a record holds under a name (a menu's ctx, a page's window). */
export function invoke(holder: object, name: string, ...args: unknown[]): unknown {
  const fn: unknown = Reflect.get(holder, name);
  if (typeof fn !== 'function') throw new TypeError(`${name} is not a function`);
  return Reflect.apply(fn, holder, args);
}

/** `value` as an element of the class `kind`, which a test looks up and then uses as one. */
function ofKind<T extends Element>(value: Element | null, kind: new () => T, what: string): T {
  const element = must(value, what);
  if (!(element instanceof kind)) throw new Error(`${what} is not a ${kind.name}`);
  return element;
}

/** The first element under `root` that matches the selector, of the class `kind`. */
export function firstOf<T extends Element>(root: ParentNode, selector: string, kind: new () => T): T {
  return ofKind(root.querySelector(selector), kind, selector);
}

/** The element of the page with this id, of the class `kind`. */
export function byIdOf<T extends Element>(id: string, kind: new () => T): T {
  return ofKind(document.getElementById(id), kind, `#${id}`);
}

/** What a stubbed api member answers: what `answer` gives when it is a function of the call's arguments, else `answer`. */
export function answerWith(answer: unknown, args: unknown[]): unknown {
  return typeof answer === 'function' ? Reflect.apply(answer, undefined, args) : answer;
}

/** A rectangle as jsdom measures one (all zeros), with `fields` over it. */
export function rectWith(fields: Record<string, number>): DOMRect {
  return Object.defineProperties(document.body.getBoundingClientRect(), Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, { value }])));
}

const isFunction = (value: unknown): value is (...args: unknown[]) => unknown => typeof value === 'function';

/** The function `name` of a test helper written in CommonJS, which declares no types. */
export function functionOf(holder: unknown, name: string): (...args: unknown[]) => unknown {
  return narrowed(fieldOf(holder, name), isFunction, name);
}

const isIterable = (value: unknown): value is Iterable<unknown> => typeof value === 'object' && value !== null && Symbol.iterator in value;

/** The texts a list or a set holds, when a stub is given one as what nothing declares. */
export function stringsOf(value: unknown): string[] {
  return Array.from(narrowed(value, isIterable, 'a list'), String);
}

/** The functions of a module by name, for a test that runs the same scenario with whatever arguments it was recorded with. */
export function callable<M extends object>(module: M): Record<keyof M & string, (...args: unknown[]) => unknown>;
export function callable(module: object): Record<string, (...args: unknown[]) => unknown> {
  return Object.fromEntries(Object.keys(module).map((name) => [name, (...args: unknown[]) => invoke(module, name, ...args)]));
}

/** `instanceof Promise`, with what it resolves to left unknown. */
export const isPromise = (value: unknown): value is Promise<unknown> => value instanceof Promise;

/** `instanceof Set` and `instanceof Map`, with what they hold left unknown. */
export const isSet = (value: unknown): value is Set<unknown> => value instanceof Set;
export const isMap = (value: unknown): value is Map<unknown, unknown> => value instanceof Map;
