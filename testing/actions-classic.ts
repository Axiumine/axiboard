// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The classic scripts of testing/ (CommonJS, no types) that the Actions golden tests load in a legacy page: the islands
// bundles as scripts and their installs, each as a typed function, and a page's window as far as the tests run code in it.
import { createRequire } from 'node:module';
import vm from 'node:vm';
import type { ReactElement } from 'react';
import { fieldOf, fieldsOf, isList, isObject } from '../src/common/unknown-values';
import { golden } from './golden-api';
import type { GoldenPage } from './golden-api';

const load = createRequire(import.meta.url);

/** A window of the harness, as far as a test runs a script in it. */
export interface EvalWindow { eval(code: string): unknown }

/** Whether `value` is a window that can run a script (a page of the golden harness). */
export function isEvalWindow(value: unknown): value is EvalWindow {
  return typeof value === 'object' && value !== null && 'eval' in value && typeof value.eval === 'function';
}

/** `value` as a window that can run a script, or a failure that says it is none. */
export function evalWindow(value: unknown): EvalWindow {
  if (!isEvalWindow(value)) throw new TypeError('the page has no window to run a script in');
  return value;
}

/** The function `name` of a helper written in CommonJS, bound to its module. */
function functionOf(holder: unknown, name: string): (...args: unknown[]) => unknown {
  const found = fieldOf(holder, name);
  if (typeof found !== 'function') throw new TypeError(`${name} is not a function`);
  return (...args) => {
    const result: unknown = Reflect.apply(found, holder, args);
    return result;
  };
}

/** The Projects view's islands bundle as one classic script (R20a): the helpers a legacy page leans on. */
export function islandsScript(): string {
  const script = functionOf(load('./r20a-islands-classic.js'), 'r20aIslandsScript')();
  if (typeof script !== 'string') throw new TypeError('r20aIslandsScript gave no text');
  return script;
}

/** The scripts of the page that are still on disk, of those named (R20b: a script that is gone is not listed). */
export function pageScripts(names: string[]): string[] {
  const kept = functionOf(load('./r20b-islands-classic.js'), 'r20bScripts')(names);
  if (!isList(kept)) throw new TypeError('r20bScripts gave no list');
  return kept.map(String);
}

/** Publishes the islands bundle's globals in the page (R20b), as islands-index.js does on the real page. */
export function installIslands(win: EvalWindow): void {
  functionOf(load('./r20b-islands-classic.js'), 'r20bInstallIslands')(win);
}

/** The golden harness as the Actions views' render helpers (renderManage, renderRun) take it: options as any object. */
export const harness = {
  loadLegacy: (options: object): Promise<GoldenPage> => golden.loadLegacy(fieldsOf(options)),
  renderReact: (element: ReactElement, options: object): Promise<GoldenPage> => golden.renderReact(element, fieldsOf(options)),
};

/** Runs `source` as a script in the page's own context: the vm context of the jsdom window of a harness page. */
export function runInPage(page: object, source: string, filename?: string): void {
  const dom = fieldOf(page, 'dom');
  const make = fieldOf(dom, 'getInternalVMContext');
  if (typeof make !== 'function') throw new TypeError('the page has no vm context');
  const context: unknown = Reflect.apply(make, dom, []);
  if (!isObject(context)) throw new TypeError('the page has no vm context');
  new vm.Script(source, filename === undefined ? {} : { filename }).runInContext(context);
}

/** The page script `parts` of `dir`: the legacy file where it is still there, else its generated classic copy (testing/classic). */
export function legacyOrClassic(dir: string, ...parts: string[]): string {
  const file = functionOf(load('./classic/pages.js'), 'legacyOrClassic')(dir, ...parts);
  if (typeof file !== 'string') throw new TypeError('legacyOrClassic gave no path');
  return file;
}
