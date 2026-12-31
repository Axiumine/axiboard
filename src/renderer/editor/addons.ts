// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The heavy parts of the editor (Vim, the language-server client, the
// languages with a grammar or a legacy mode of their own) are add-ons, each a
// module of editor/addons/ loaded with import() the first time an editor needs
// it: Vite makes each a chunk of its own, next to the pages
// (out/renderer/chunks/), whose CodeMirror (@codemirror/*, @lezer/*, marked)
// is the editor's own, one copy for the whole build (scripts/editor-chunks.mjs
// checks it when the renderer is built). What the add-on's module exports is
// the add-on: loadAddon keeps the module import() resolved to, by name.

import type { Extension } from '@codemirror/state';
import type * as VimAddon from './addons/vim';
import { present } from '../../common/present';

/** What an add-on of languages exports: the editor's support for a language, by its name. */
interface LanguageAddon {
  support: (name: string) => Extension | null;
}
/** The add-ons of languages: the legacy modes, and lang-<grammar> for each grammar of its own. */
type LanguageAddonName = 'languages' | `lang-${string}`;

/** The add-ons, by name: editor/addons/<name>.ts. */
const ADDONS: Record<string, () => Promise<unknown>> = {
  'lang-csharp': () => import('./addons/lang-csharp'),
  'lang-elixir': () => import('./addons/lang-elixir'),
  'lang-hcl': () => import('./addons/lang-hcl'),
  'lang-jinja': () => import('./addons/lang-jinja'),
  'lang-less': () => import('./addons/lang-less'),
  'lang-liquid': () => import('./addons/lang-liquid'),
  'lang-php': () => import('./addons/lang-php'),
  'lang-ruby': () => import('./addons/lang-ruby'),
  'lang-sass': () => import('./addons/lang-sass'),
  'lang-svelte': () => import('./addons/lang-svelte'),
  'lang-vue': () => import('./addons/lang-vue'),
  'lang-zig': () => import('./addons/lang-zig'),
  languages: () => import('./addons/languages'),
  lsp: () => import('./addons/lsp'),
  vim: () => import('./addons/vim'),
};

const loading = new Map<string, Promise<unknown>>(); // name → Promise of the add-on's exports
const loaded = new Map<string, unknown>(); // name → the add-on's exports, once loaded

/** The names of the add-ons (for the build's check and the tests). */
function addonNames(): string[] {
  return Object.keys(ADDONS);
}

/** Why a load failed, as text: an Error's message, else whatever was thrown. */
function reasonText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The add-on `name`, loaded once for the page. Rejects when it cannot be loaded. */
function loadAddon<T = unknown>(name: string): Promise<T>;
function loadAddon(name: string): Promise<unknown> {
  const ready = loadedAddon(name);
  if (ready) return Promise.resolve(ready);
  if (typeof document === 'undefined') return Promise.reject(new Error(`No page to load the editor's ${name} into`));
  if (!loading.has(name)) {
    const load = Object.hasOwn(ADDONS, name) ? ADDONS[name] : null;
    const started = load ? load() : Promise.reject(new Error('no such add-on'));
    loading.set(
      name,
      started.then(
        (exports) => {
          loaded.set(name, exports);
          return exports;
        },
        (err: unknown) => {
          loading.delete(name);
          throw new Error(`Could not load the editor's ${name} (${reasonText(err)})`);
        },
      ),
    );
  }
  return present(loading.get(name), 'add-on being loaded');
}

/** The add-on if it is already loaded, else null (no loading). */
function loadedAddon(name: 'vim'): typeof VimAddon | null;
function loadedAddon(name: LanguageAddonName): LanguageAddon | null;
function loadedAddon(name: string): unknown;
function loadedAddon(name: string): unknown {
  return loaded.get(name) ?? null;
}

/** For tests: `exports` as the add-on `name`, loaded (a test that imports an add-on's module itself has it). */
function registerLoadedAddon(name: string, exports: unknown): void {
  loaded.set(name, exports);
}

export { loadAddon, loadedAddon, addonNames, registerLoadedAddon, reasonText };
export type { LanguageAddonName };
