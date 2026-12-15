// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The add-ons the editor loads when it needs them: the registry's names, one load per name and the errors (the Vim
// add-on's :w: addons/vim.test.tsx).
import { afterEach, describe, expect, test, vi } from 'vitest';
import { addonNames, loadAddon, loadedAddon, reasonText, registerLoadedAddon } from './addons';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock('./addons/lang-zig');
  vi.resetModules();
  document.body.replaceChildren();
});

describe('the registry', () => {
  test('names every add-on', () => {
    expect(addonNames()).toEqual([
      'lang-csharp', 'lang-elixir', 'lang-hcl', 'lang-jinja', 'lang-less', 'lang-liquid', 'lang-php', 'lang-ruby', 'lang-sass',
      'lang-svelte', 'lang-vue', 'lang-zig', 'languages', 'lsp', 'vim',
    ]);
  });

  test('loads each add-on once, and hands the same exports to everyone who asks again', async () => {
    for (const name of addonNames()) {
      expect(loadedAddon(name)).toBeNull();
      const first = await loadAddon<Record<string, unknown>>(name);
      expect(Object.keys(first).length, name).toBeGreaterThan(0);
      expect(loadedAddon(name)).toBe(first);
      expect(await loadAddon(name)).toBe(first);
    }
  });

  test('shares one load between callers that ask before it is done', async () => {
    vi.resetModules();
    const fresh = await import('./addons');
    const [a, b] = await Promise.all([fresh.loadAddon('lang-php'), fresh.loadAddon('lang-php')]);
    expect(a).toBe(b);
    expect(fresh.loadedAddon('lang-php')).toBe(a);
  });

  test('takes an add-on a test registered as loaded', async () => {
    const exports = { fake: true };
    registerLoadedAddon('lang-zig', exports);
    expect(loadedAddon('lang-zig')).toBe(exports);
    expect(await loadAddon('lang-zig')).toBe(exports);
  });

  test('rejects an unknown name, and a page that is not there to load into', async () => {
    await expect(loadAddon('nothing')).rejects.toThrow("Could not load the editor's nothing (no such add-on)");
    await expect(loadAddon('toString')).rejects.toThrow("Could not load the editor's toString (no such add-on)");
    vi.stubGlobal('document', undefined);
    await expect(loadAddon('lang-less-other')).rejects.toThrow("No page to load the editor's lang-less-other into");
  });
});

describe('reasonText', () => {
  test('is the message of an Error, and the text of anything else that was thrown', () => {
    expect(reasonText(new Error('boom'))).toBe('boom');
    expect(reasonText('plain reason')).toBe('plain reason');
    expect(reasonText(42)).toBe('42');
    expect(reasonText(null)).toBe('null');
  });
});

describe('an add-on that cannot be loaded', () => {
  test('rejects with the reason, and is tried again at the next ask', async () => {
    vi.resetModules();
    vi.doMock('./addons/lang-zig', () => { throw new Error('boom'); });
    const fresh = await import('./addons');
    await expect(fresh.loadAddon('lang-zig')).rejects.toThrow(/^Could not load the editor's lang-zig \(/);
    expect(fresh.loadedAddon('lang-zig')).toBeNull();
    await expect(fresh.loadAddon('lang-zig')).rejects.toThrow(/^Could not load the editor's lang-zig \(/);
  });
});
