// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of the golden harness (../env.js, ../load-legacy.js) that the R17, R18b and R20b pages and scenarios use,
// with the window of each page as `W`.
import type { Context } from 'node:vm';
import type { ApiCall } from '../fake-api';

export type { ApiCall };

export type Dialog = { type: string; message: string; value?: string | null };

/** memoryStorage of ../env.js. */
export type MemoryStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  dump(): Record<string, string>;
};

/** What a jsdom window's ResizeObserver or IntersectionObserver stand-in keeps. */
export type StandInObserver = { callback(entries: unknown[], observer?: unknown): void };

export type EventInit = Record<string, unknown>;

/** An element the scenarios read a control's state of. */
export type Control = HTMLElement & { value?: string; checked?: boolean; disabled?: boolean };

export type LegacyEnv<W> = {
  window: W;
  document: Document;
  dom: { getInternalVMContext(): Context };
  fake: { take(): ApiCall[]; listeners(method: string): unknown[]; setResult(method: string, result: unknown): void };
  localStorage: MemoryStorage;
  sessionStorage: MemoryStorage;
  dialogs: Dialog[];
  errors: unknown[];
  observers: Array<{ type: string; observer: StandInObserver }>;
  close(): void;
  settle(rounds?: number): Promise<void>;
  eval(code: 'recentFilesByProject'): Map<string, unknown>;
  eval(code: string): unknown;
  html(selector?: string): string;
  click(selector: string | Element): Promise<Element>;
  input(selector: string | Element, value: string): Promise<Element>;
  change(selector: string | Element, value?: string): Promise<Element>;
  keydown(selector: string | Element, key: string, init?: EventInit): Promise<Element>;
  dispatch(selector: string | Element, type: string, init?: EventInit, ctor?: string): Promise<Element>;
  run<T>(fn: (window: W) => T): Promise<Awaited<T>>;
  tick(ms: number): Promise<void>;
  emit(method: string, ...args: unknown[]): Promise<number>;
};

/** The window's own members the pages' stand-ins and the scenarios use (no `typeof globalThis`: its `eval` is any). */
export type DomWindow = {
  document: Document;
  Map: MapConstructor;
  Set: SetConstructor;
  Date: DateConstructor;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
  FocusEvent: typeof FocusEvent;
  PointerEvent: typeof PointerEvent;
  WheelEvent: typeof WheelEvent;
  Element: typeof Element;
  HTMLElement: typeof HTMLElement;
  location: Location;
  addEventListener(type: string, listener: () => void): void;
  eval(code: string): unknown;
};

/** What golden.loadLegacy takes, as these pages give it. */
export type LegacyPageOptions<W> = {
  html: string;
  url?: string;
  scripts?: string[];
  primitives?: boolean;
  localStorage?: Record<string, string>;
  results?: Record<string, unknown>;
  dialogs?: { confirm?: boolean; prompt?: string | null };
  beforeScripts?: (env: LegacyEnv<W>) => void;
};

/** testing/golden (../index.js) as the pages and scenarios are given it: what they call of it. */
export type Golden = {
  loadLegacy<W>(opts: LegacyPageOptions<W>): Promise<LegacyEnv<W>>;
  normalizeHtml(node: Node | string | null, opts?: { whitespace?: 'keep' | 'collapse'; skip?: string; inner?: boolean }): string;
  cloneArg(value: unknown): unknown;
};
