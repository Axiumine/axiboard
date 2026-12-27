// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden harness (testing/golden, CommonJS) as the TypeScript tests use it: the members they call, typed.
import { createRequire } from 'node:module';
import type { Context } from 'node:vm';
import type { ReactElement } from 'react';
import { unchecked } from './stand-in';

export interface ApiCall {
  method: string;
  args: unknown[];
}

/** A page of the harness, with its interactions; renderReact and loadLegacy put a view in it. */
export interface GoldenPage {
  window: Window & typeof globalThis & Record<string, unknown>;
  document: Document;
  container: HTMLElement;
  fake: { api: Record<string, unknown>; take(): ApiCall[]; setResult(method: string, result: unknown): void };
  api: Record<string, unknown>;
  dialogs: unknown[];
  errors: Error[];
  /** The console calls of the page. */
  console: { level: string; args: string[] }[];
  dom: { getInternalVMContext(): Context };
  localStorage: Storage & { dump(): Record<string, string> };
  sessionStorage: Storage & { dump(): Record<string, string> };
  run<T>(fn: (page: Window & typeof globalThis & Record<string, unknown>) => T): Promise<T>;
  html(selector?: string): string;
  snapshot(selector: string, options: { normalize?: object; extra?: object }): { html: string; calls: unknown[] };
  click(target: string | Element): Promise<unknown>;
  input(target: string | Element, value: string): Promise<unknown>;
  keydown(selector: string, key: string, init?: object): Promise<unknown>;
  change(selector: string, value?: string): Promise<unknown>;
  dispatch(selector: string, type: string, init?: object, ctor?: string): Promise<unknown>;
  emit(method: string, ...args: unknown[]): Promise<number>;
  settle(): Promise<void>;
  tick(ms: number): Promise<void>;
  rerender?(element: unknown): Promise<void>;
  unmount(): Promise<void>;
  close(): void;
}

export interface Golden {
  missingDeps(): string;
  normalizeHtml(html: string | Node, options?: { whitespace?: 'trim' | 'collapse' | 'preserve'; inner?: boolean; formState?: boolean; ignoreAttrs?: string[] }): string;
  expectGolden(name: string, value: unknown, options: { dir: string }): unknown;
  matchGolden(name: string, value: unknown, options: { dir: string }): unknown;
  createEnv(options?: Record<string, unknown>): GoldenPage;
  loadLegacy(options?: object): Promise<GoldenPage>;
  renderReact(element: ReactElement, options?: object): Promise<GoldenPage>;
  legacyPageHtml(page: string): string;
  settle(): Promise<void>;
  legacyRoot(): string;
  cloneArg(value: unknown): unknown;
}

const load: (id: string) => unknown = createRequire(import.meta.url);
export const golden = unchecked<Golden>(load('./golden/index.js'));

/** PICONS, which projects-view.js declared: the typed dictionary of src/renderer/ui/icons.ts as a script of a page (R20a). */
export function piconsSource(): string {
  const classic = unchecked<{ r20aGlobalsScript(names: string[]): string }>(load('./r20a-islands-classic.js'));
  return classic.r20aGlobalsScript(['PICONS']);
}
