// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vim mode's hook: the extensions it gives for the preference, the app's keys that go before Vim's, and the mode the
// status bar shows (over the real Vim add-on).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { findKeymap, findSupport } from './find';
import { must } from '../../../testing/must';

type HookModule = typeof import('./vim-hook');
type AddonsModule = typeof import('./addons');

// The Vim add-on is a chunk loaded on demand: on a busy machine it takes more than the second waitFor gives.
const SLOW = 20_000;
vi.setConfig({ testTimeout: 30_000 });

let hook: HookModule;
let addons: AddonsModule;
let views: EditorView[] = [];

beforeEach(async () => {
  vi.resetModules();
  addons = await import('./addons');
  hook = await import('./vim-hook');
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.doUnmock('./addons');
});

function open(extensions: ReturnType<HookModule['vimExtension']>): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({ state: EditorState.create({ doc: 'one two', extensions: [hook.vimMode, ...extensions] }), parent: host });
  views.push(view);
  return view;
}

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
};

describe('vimExtension', () => {
  test('gives nothing while the preference is off', () => {
    expect(hook.vimExtension(false, () => {})).toEqual([]);
  });

  test('on, before the add-on is loaded: nothing now, and whenLoaded once it is', async () => {
    const whenLoaded = vi.fn();
    expect(hook.vimExtension(true, whenLoaded)).toEqual([]);
    await vi.waitFor(() => expect(whenLoaded).toHaveBeenCalledTimes(1), { timeout: SLOW });
    expect(addons.loadedAddon('vim')).not.toBeNull();
  });

  test("on, with the add-on loaded: the app's keys, Vim and the mode tracker", async () => {
    await addons.loadAddon('vim');
    const whenLoaded = vi.fn();
    expect(hook.vimExtension(true, whenLoaded)).toHaveLength(3);
    expect(whenLoaded).not.toHaveBeenCalled();
  });

  test('says so in the console when the add-on cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('./addons', () => ({
      loadAddon: () => Promise.reject(new Error("Could not load the editor's vim")),
      loadedAddon: () => null,
    }));
    const failing = await import('./vim-hook');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const whenLoaded = vi.fn();
    expect(failing.vimExtension(true, whenLoaded)).toEqual([]);
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('[vim]', "Could not load the editor's vim"), { timeout: SLOW });
    expect(whenLoaded).not.toHaveBeenCalled();
  });
});

describe('modeName', () => {
  test.each([
    [null, 'NORMAL'],
    [undefined, 'NORMAL'],
    [{}, 'NORMAL'],
    [{ mode: 'normal' }, 'NORMAL'],
    [{ mode: 'insert' }, 'INSERT'],
    [{ mode: 'replace' }, 'REPLACE'],
    [{ mode: 'visual' }, 'VISUAL'],
    [{ mode: 'visual', subMode: 'linewise' }, 'VISUAL LINE'],
    [{ mode: 'visual', subMode: 'blockwise' }, 'VISUAL BLOCK'],
  ])('%j is %s', (change, name) => {
    expect(hook.modeName(change)).toBe(name);
  });
});

describe('the mode the status bar shows', () => {
  test("is null when Vim is off, NORMAL once it is on, and follows Vim's mode changes", async () => {
    await addons.loadAddon('vim');
    const off = open([]);
    expect(off.state.field(hook.vimMode)).toBeNull();
    const view = open(hook.vimExtension(true, () => {}));
    await settle();
    expect(view.state.field(hook.vimMode)).toBe('NORMAL');
    const cm = addons.loadedAddon<typeof import('./addons/vim')>('vim')?.getCM(view);
    if (!cm) throw new Error('Vim has an adapter for the editor');
    const dispatch = vi.spyOn(view, 'dispatch');
    cm.signal('vim-mode-change', { mode: 'normal' });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    cm.signal('vim-mode-change', { mode: 'insert' });
    await settle();
    expect(view.state.field(hook.vimMode)).toBe('INSERT');
    cm.signal('vim-mode-change', { mode: 'visual', subMode: 'linewise' });
    await settle();
    expect(view.state.field(hook.vimMode)).toBe('VISUAL LINE');
  });

  test('is cleared when Vim goes away, and a destroyed editor is left alone', async () => {
    await addons.loadAddon('vim');
    const view = open(hook.vimExtension(true, () => {}));
    await settle();
    view.dispatch({ effects: [] });
    expect(view.state.field(hook.vimMode)).toBe('NORMAL');
    const cm = addons.loadedAddon<typeof import('./addons/vim')>('vim')?.getCM(view);
    const off = vi.spyOn(must(cm), 'off');
    view.destroy();
    expect(off).toHaveBeenCalledWith('vim-mode-change', expect.any(Function));
    await settle();
  });
});

describe('an editor Vim has no adapter for', () => {
  test('shows nothing, listens to nothing, and leaves the state alone when it goes', async () => {
    vi.resetModules();
    const fake = { vim: () => [], getCM: () => null };
    vi.doMock('./addons', () => ({ loadAddon: () => Promise.resolve(fake), loadedAddon: () => fake }));
    const bare = await import('./vim-hook');
    // No vimMode field in this editor: the tracker has nowhere to write, and nothing to clear.
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({ state: EditorState.create({ doc: 'x', extensions: bare.vimExtension(true, () => {}) }), parent: host });
    views.push(view);
    const dispatch = vi.spyOn(view, 'dispatch');
    await settle();
    expect(view.state.field(bare.vimMode, false)).toBeUndefined();
    dispatch.mockClear();
    view.destroy();
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe("the app's keys come before Vim's", () => {
  const press = (view: EditorView, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    view.contentDOM.dispatchEvent(event);
    return event;
  };

  test("a key of the app's scope runs and is kept from Vim; any other key passes", () => {
    const view = open([hook.appKeysFirst, findKeymap(), findSupport]);
    const find = press(view, { key: 'f', code: 'KeyF', ctrlKey: true });
    expect(find.defaultPrevented).toBe(true);
    expect(view.dom.parentElement?.querySelector('.cm-find-bar')).not.toBeNull();
    const plain = press(view, { key: 'a', code: 'KeyA' });
    expect(plain.defaultPrevented).toBe(false);
  });
});
