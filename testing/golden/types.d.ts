// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The types of the golden harness (testing/golden/*.js): declarations only.
/// <reference lib="dom" />

import type { JSDOM } from 'jsdom';
import type { ReactNode } from 'react';

/** What renderReact renders. */
export type ViewElement = ReactNode;

/** Any function the harness stores and calls without knowing its parameters. */
export type Listener = (...args: unknown[]) => unknown;

export interface ApiCall {
  method: string;
  args: unknown[];
}

export interface FakeApi {
  /** The Proxy to install as window.api. */
  api: Record<string, Listener>;
  /** Every call, in order ({method, args} deep-cloned). */
  calls: ApiCall[];
  /** Calls the listeners of an on* subscription; returns how many. */
  emit(method: string, ...args: unknown[]): number;
  /** The live listeners of an on* subscription. */
  listeners(method: string): Listener[];
  /** Sets or replaces a canned result. */
  setResult(method: string, result: unknown): void;
  /** Returns the calls so far and clears them. */
  take(): ApiCall[];
  /** Forgets the calls (listeners and results stay). */
  clear(): void;
}

export interface FakeApiOptions {
  results?: Record<string, unknown>;
  defaultResult?: unknown;
  promiseByDefault?: boolean;
}

/** The env's window: the DOM's, plus whatever globals a page or a test puts on it. */
export type PageWindow = { eval(code: string): unknown } & Window & typeof globalThis & Record<string, unknown>;

export interface MemoryStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: unknown): void;
  removeItem(key: string): void;
  clear(): void;
  /** Everything stored, as a plain object (for goldens). */
  dump(): Record<string, string>;
}

export interface FakeTimer {
  id: number;
  at: number;
  fn: Listener;
  args: unknown[];
  every: number | null;
}

export interface Clock {
  now: number;
  start: number;
  nextId: number;
  timers: Map<number, FakeTimer>;
  add(fn: Listener, ms: unknown, args: unknown[], every: unknown): number;
  clear(id: number): void;
  due(limit: number): FakeTimer | null;
  run(timer: FakeTimer): void;
  tick(ms: number): void;
  runAll(limit?: number): number;
  pending(): number;
}

/** Options a caller may also pass as undefined, as the capture tests do (exactOptionalPropertyTypes). */
type MayBeUndefined<T> = { [K in keyof T]?: T[K] | undefined };

export type EnvOptions = MayBeUndefined<EnvSettings>;

interface EnvSettings {
  /** The page's HTML (default: an empty page). */
  html?: string;
  /** Sets location (and its query, for the page modes). Default 'http://localhost/index.html'. */
  url?: string;
  /** The fake clock's start (ms); false keeps real time and timers. */
  time?: number | false;
  /** Math.random's seed (default 1); false keeps the real one. */
  seed?: number | false;
  localStorage?: Record<string, string>;
  sessionStorage?: Record<string, string>;
  /** Canned window.api results (see createFakeApi). */
  results?: Record<string, unknown>;
  /** A fake api of one's own instead. */
  api?: FakeApi;
  /** Set on window before any script (e.g. PROJECT_WINDOW: true). */
  globals?: Record<string, unknown>;
  /** Answers of confirm()/prompt(). */
  dialogs?: { confirm?: boolean; prompt?: string | null };
  /** Which media queries match (default none). */
  matchMedia?: (query: string) => boolean;
  /** The page's console output (default 'collect'). */
  console?: 'collect' | 'print';
}

export interface ConsoleCall {
  level: string;
  args: string[];
}

export interface DialogCall {
  type: 'alert' | 'confirm' | 'prompt';
  message: string;
  value?: unknown;
}

export interface FakeObserver {
  callback: Listener;
  observe(): void;
  unobserve(): void;
  disconnect(): void;
  takeRecords(): unknown[];
}

/** What createEnv returns: the window and what it records. */
export interface CoreEnv {
  window: PageWindow;
  document: Document;
  dom: JSDOM;
  clock: Clock | null;
  fake: FakeApi;
  api: FakeApi['api'];
  calls: ApiCall[];
  localStorage: MemoryStorage;
  sessionStorage: MemoryStorage;
  /** console calls of the page */
  console: ConsoleCall[];
  /** jsdom errors (uncaught errors in handlers, "not implemented") */
  errors: Error[];
  /** alert/confirm/prompt calls */
  dialogs: DialogCall[];
  /** navigator.clipboard writes */
  clipboard: unknown[];
  /** window.open calls */
  opened: { url: string; target: unknown }[];
  observers: { type: string; observer: FakeObserver }[];
  settle(rounds?: number): Promise<void>;
  /** Runs code in the window (reads lexical globals of classic scripts). */
  eval(code: string): unknown;
  close(): void;
}

export interface NormalizeOptions {
  /**
   * trim (default): runs of whitespace become one space, text is trimmed, whitespace-only text is dropped;
   * collapse: runs become one space, whitespace-only text between elements is dropped;
   * preserve: text as is.
   */
  whitespace?: 'trim' | 'collapse' | 'preserve';
  /** Attribute names left out everywhere. */
  ignoreAttrs?: string[];
  /** Leave out data-react-owned (default true). */
  ignoreReactOwned?: boolean;
  /** A selector: matching elements (and their subtrees) are left out. */
  skip?: string;
  /**
   * Adds the live state of form controls as pseudo-attributes after the real ones (default true): `@value`
   * (input, textarea, select) and `@checked` (checkbox, radio); the HTML alone does not show what code set.
   */
  formState?: boolean;
  /** For an element, its children only. */
  inner?: boolean;
  /** Spaces per level (default 2); 0 puts everything on one line. */
  indent?: number;
}

/** A selector (looked up under the view's root, then in the document), or the node itself. */
export type Target = string | Element | Document;

export type AnyEventInit = MouseEventInit &
  KeyboardEventInit &
  WheelEventInit &
  FocusEventInit &
  InputEventInit &
  CustomEventInit;

/** The interactions, the same for the legacy page and the React component. */
export interface Interactions {
  click(selector: Target): Promise<unknown>;
  /** Types `value` into an input or textarea: sets it, then fires input. */
  input(selector: Target, value: string): Promise<unknown>;
  /** Picks `value` in a select (or sets a control): sets it, then fires input and change. */
  change(selector: Target, value?: string): Promise<unknown>;
  /** Fires keydown (and keyup) with `key` and modifiers. */
  keydown(selector: Target, key: string, init?: KeyboardEventInit): Promise<unknown>;
  /** Any event: `dispatch(sel, 'contextmenu', {clientX: 3}, 'MouseEvent')`. */
  dispatch(selector: Target, type: string, init?: AnyEventInit, ctor?: string): Promise<unknown>;
  /** Runs `fn(window)` as an interaction (inside act for React). */
  run<T>(fn: (window: PageWindow) => T): Promise<T>;
  /** Moves the fake clock (runs the timers due), then lets Promises settle. */
  tick(ms: number): Promise<void>;
  /** Calls the listeners of an on* subscription of window.api. */
  emit(method: string, ...args: unknown[]): Promise<number>;
}

export interface SnapshotOptions {
  normalize?: NormalizeOptions;
  extra?: Record<string, unknown>;
}

export interface Snapshot extends Record<string, unknown> {
  html: string;
  calls: ApiCall[];
}

export interface View extends Interactions {
  /** The normalized HTML of `selector` under the root (the root's children when omitted). */
  html(selector?: string, opts?: NormalizeOptions): string;
  /** The HTML of `selector` and the api calls since the last snapshot (or the start); `extra` is merged in. */
  snapshot(selector?: string, options?: SnapshotOptions): Snapshot;
}

/** An env with a view in it (withView). */
export type Env = CoreEnv & View;

export type LegacyOptions = MayBeUndefined<LegacySettings>;

interface LegacySettings extends EnvSettings {
  page?: string;
  root?: string;
  scripts?: Array<string | RegExp> | ((src: string) => boolean);
  upTo?: string | RegExp;
  allow?: Array<string | RegExp>;
  deny?: RegExp[];
  onScriptError?: 'throw' | 'collect';
  missing?: 'skip' | 'throw';
  beforeScripts?: (env: Env & ScriptLists) => void;
  primitives?: boolean;
  islands?: boolean;
}

export interface ScriptLists {
  /** The srcs that ran. */
  loaded: string[];
  /** Denied. */
  skipped: string[];
  missing: string[];
}

/** What loadLegacy resolves to. */
export type LegacyEnv = Env & ScriptLists;

export interface RenderOptions extends EnvOptions {
  env?: CoreEnv;
  container?: string;
  lexical?: boolean | string[];
}

/** What renderReact resolves to. */
export type ReactEnv = Env & {
  container: Element;
  rerender(element: ViewElement): Promise<void>;
  unmount(): Promise<void>;
};

export interface ScriptTag {
  src: string;
  file?: string;
  inline?: boolean;
  code?: string;
  removed?: boolean;
}

/** The harness as testing/golden/index.js exports it. */
export type Golden = typeof import('./index.js');
