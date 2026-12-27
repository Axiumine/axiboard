// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session file panel golden's page boundary (R23e). The panel and the viewers import what they used
// to read by bare name (the icons, the context menu, the app shell's maps, the scrolling bar); the
// world gives those as lexical globals of its page (PAGE_LEXICAL, installed on globalThis by
// renderReact) or not at all (the page has no bindScrollingTabs). These mocks reach them there, when used.
import { invoke } from '../read';

type Rec = Record<string, unknown>;
const g = (name: string): unknown => Reflect.get(globalThis, name);

/** `actual` with the values read off the page's globals when used; its own until there is a page, for a module that reads them as it loads. */
export function valuesFromGlobals(actual: Rec, names: readonly string[]): Rec {
  const out: Rec = { ...actual };
  for (const name of names) Object.defineProperty(out, name, { get: () => g(name) ?? actual[name], enumerable: true, configurable: true });
  return out;
}

/** Functions that call the page's global of the same name; absent, they do nothing (the call was guarded away). */
export function callsToGlobals(names: readonly string[]): Rec {
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]): unknown => {
        const fn = g(name);
        return typeof fn === 'function' ? invoke(fn, ...args) : undefined;
      },
    ]),
  );
}

/** app/shell/state.ts over the page's lexical globals: the maps and sessionMap(). */
export function stateFromGlobals(actual: Rec): Rec {
  return valuesFromGlobals({ ...actual, sessionMap: () => g('sessionMap') }, ['openSessions', 'pendingSessions']);
}

/** shared/file-icons over the page's fileIconHtml; a page without it drew no icon (the old `typeof` guard). */
export function fileIconsFromGlobals(actual: Rec): Rec {
  return {
    ...actual,
    fileIconHtml: (...args: unknown[]): string => {
      const fn = g('fileIconHtml');
      return typeof fn === 'function' ? String(invoke(fn, ...args)) : '';
    },
  };
}
