// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor preferences: stored in localStorage, announced to every editor of the window (an event) and of the other
// windows (storage), kept in the global settings and in the main process, and what each gives an editor.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { clearApi, setApi } from '../../../testing/editor/window-api';
import { callsOf } from '../../../testing/must';
import { effectsOf } from './effects';

type PrefsModule = typeof import('./prefs');

// The Vim add-on is a chunk loaded on demand: on a busy machine it takes more than the second waitFor gives.
const SLOW = 20_000;
vi.setConfig({ testTimeout: 30_000 });

let prefs: PrefsModule;
let views: EditorView[] = [];

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  prefs = await import('./prefs');
});
afterEach(() => {
  for (const view of views) view.destroy();
  views = [];
  document.body.innerHTML = '';
  clearApi();
  vi.restoreAllMocks();
});

function open(context = {}): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView({ state: EditorState.create({ doc: 'a  b \nsecond line', extensions: [prefs.firstPrefExtensions(context), prefs.prefExtensions(context)] }), parent: host });
  views.push(view);
  return view;
}

describe('reading and setting a preference', () => {
  test("reads the preference's default until a choice is stored", () => {
    expect(prefs.readPref('whitespace')).toBe(false);
    expect(prefs.readPref('minimap')).toBe(true);
    expect(prefs.readPref('stickyScroll')).toBe(true);
    expect(prefs.readPref('languageServers')).toBe(true);
    expect(prefs.readPref('vim')).toBe(false);
  });

  test("setPref stores the choice, in localStorage under the preference's key, and announces it", () => {
    const heard: unknown[] = [];
    window.addEventListener(prefs.PREF_EVENT, (e) => heard.push(Reflect.get(e, 'detail')), { once: true });
    prefs.setPref('whitespace', true);
    expect(localStorage.getItem('editorShowWhitespace')).toBe('true');
    expect(prefs.readPref('whitespace')).toBe(true);
    expect(heard).toEqual([{ name: 'whitespace', on: true }]);
    prefs.setPref('minimap', false);
    expect(prefs.readPref('minimap')).toBe(false);
  });

  test('togglePref flips the stored choice', () => {
    prefs.togglePref('minimap');
    expect(prefs.readPref('minimap')).toBe(false);
    prefs.togglePref('minimap');
    expect(prefs.readPref('minimap')).toBe(true);
  });

  test('a preference that is not defined is an error', () => {
    expect(() => prefs.readPref('nothing')).toThrow('No editor preference nothing');
  });

  test('when the storage is closed, the default is read and a choice is still announced', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('closed');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('closed');
    });
    expect(prefs.readPref('minimap')).toBe(true);
    const heard = vi.fn();
    window.addEventListener(prefs.PREF_EVENT, heard, { once: true });
    expect(() => prefs.setPref('minimap', false)).not.toThrow();
    expect(heard).toHaveBeenCalledTimes(1);
  });
});

describe('the global settings and the main process', () => {
  test('a change of whitespace, minimap, sticky scroll or Vim goes to the global settings, once', () => {
    const patchSetting = vi.fn();
    setApi({ patchSetting });
    prefs.setPref('whitespace', true);
    prefs.setPref('minimap', false);
    prefs.setPref('stickyScroll', false);
    prefs.setPref('vim', true);
    expect(callsOf(patchSetting)).toEqual([
      ['global', { editorPrefs: { whitespace: true } }],
      ['global', { editorPrefs: { minimap: false } }],
      ['global', { editorPrefs: { stickyScroll: false } }],
      ['global', { editorPrefs: { vim: true } }],
    ]);
  });

  test('a change that comes from the app is not sent back', () => {
    const patchSetting = vi.fn();
    setApi({ patchSetting });
    prefs.setPref('whitespace', true, { fromApp: true });
    expect(patchSetting).not.toHaveBeenCalled();
    expect(prefs.readPref('whitespace')).toBe(true);
  });

  test('a window without the settings API only keeps localStorage', () => {
    expect(() => prefs.setPref('whitespace', true)).not.toThrow();
    setApi({});
    expect(() => prefs.setPref('whitespace', false)).not.toThrow();
    expect(prefs.readPref('whitespace')).toBe(false);
  });

  test('the language servers switch is told to the main process', () => {
    const setLanguageServers = vi.fn();
    setApi({ setLanguageServers });
    prefs.setPref('languageServers', false);
    expect(setLanguageServers).toHaveBeenCalledWith(false);
    prefs.setPref('languageServers', true, { fromApp: true });
    expect(setLanguageServers).toHaveBeenCalledTimes(1);
    clearApi();
    expect(() => prefs.setPref('languageServers', true)).not.toThrow();
    setApi({});
    expect(() => prefs.setPref('languageServers', true)).not.toThrow();
  });
});

describe('onPrefChange', () => {
  test('hears a change in this window, and a change of a stored key in another one', () => {
    const heard: string[] = [];
    const stop = prefs.onPrefChange((name) => heard.push(name));
    prefs.setPref('vim', true);
    window.dispatchEvent(new StorageEvent('storage', { key: 'editorMinimap', newValue: 'false' }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated', newValue: 'x' }));
    expect(heard).toEqual(['vim', 'minimap']);
    stop();
    prefs.setPref('vim', false);
    window.dispatchEvent(new StorageEvent('storage', { key: 'editorMinimap' }));
    expect(heard).toEqual(['vim', 'minimap']);
  });

  test('without a window there is nothing to hear, and nothing to stop', () => {
    vi.stubGlobal('window', undefined);
    try {
      const stop = prefs.onPrefChange(() => {
        throw new Error('never');
      });
      expect(stop).not.toThrow();
      expect(() => prefs.setPref('whitespace', true)).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(prefs.readPref('whitespace')).toBe(true);
  });
});

describe('what a preference gives an editor', () => {
  test('prefExtensions: the context, the sync and the compartments of the preferences that are not first', () => {
    const context = { compact: true, file: '/x/a.ts' };
    const extensions = prefs.prefExtensions(context);
    // editorContext, prefSync and the whitespace, minimap and sticky scroll compartments (not Vim's: it goes first).
    expect(extensions).toHaveLength(5);
    const state = EditorState.create({ extensions });
    expect(state.facet(prefs.editorContext)).toEqual(context);
    expect(prefs.firstPrefExtensions()).toHaveLength(1);
  });

  test("the editor's context is the merge of the contexts given", () => {
    const state = EditorState.create({ extensions: [prefs.editorContext.of({ readOnly: true }), prefs.editorContext.of({ merge: true })] });
    expect(state.facet(prefs.editorContext)).toEqual({ readOnly: true, merge: true });
  });

  test('prefActive: whitespace follows its choice; the minimap and sticky scroll not in a compact editor', () => {
    const full = EditorState.create({ extensions: prefs.prefExtensions({}) });
    expect(prefs.prefActive(full, 'whitespace')).toBe(false);
    expect(prefs.prefActive(full, 'minimap')).toBe(true);
    expect(prefs.prefActive(full, 'stickyScroll')).toBe(true);
    const compact = EditorState.create({ extensions: prefs.prefExtensions({ compact: true }) });
    expect(prefs.prefActive(compact, 'minimap')).toBe(false);
    expect(prefs.prefActive(compact, 'stickyScroll')).toBe(false);
    prefs.setPref('whitespace', true);
    expect(prefs.prefActive(EditorState.create({ extensions: prefs.prefExtensions({}) }), 'whitespace')).toBe(true);
  });

  test("prefActive: an editor that was not given the preference's compartment has nothing of it", () => {
    prefs.setPref('whitespace', true);
    expect(prefs.prefActive(EditorState.create(), 'whitespace')).toBe(false);
  });

  test('prefActive: a preference without a compartment is its stored choice', () => {
    const state = EditorState.create({ extensions: prefs.prefExtensions({}) });
    expect(prefs.prefActive(state, 'languageServers')).toBe(true);
    prefs.setPref('languageServers', false);
    expect(prefs.prefActive(state, 'languageServers')).toBe(false);
  });
});

describe('every open editor follows the preferences', () => {
  test('a change reconfigures the editor, and tells the panels with prefChanged', () => {
    const told: string[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'x',
        extensions: [
          prefs.prefExtensions(),
          EditorView.updateListener.of((update) => {
            for (const tr of update.transactions) for (const e of effectsOf(tr)) if (e.is(prefs.prefChanged)) told.push(e.value);
          }),
        ],
      }),
      parent: host,
    });
    views.push(view);
    expect(prefs.prefActive(view.state, 'whitespace')).toBe(false);
    prefs.setPref('whitespace', true);
    expect(prefs.prefActive(view.state, 'whitespace')).toBe(true);
    expect(told).toEqual(['whitespace']);
    prefs.setPref('whitespace', false);
    expect(prefs.prefActive(view.state, 'whitespace')).toBe(false);
    expect(told).toEqual(['whitespace', 'whitespace']);
  });

  test('a preference without a compartment only announces itself', () => {
    const told: string[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'x',
        extensions: [
          prefs.prefExtensions(),
          EditorView.updateListener.of((update) => {
            for (const tr of update.transactions) for (const e of effectsOf(tr)) if (e.is(prefs.prefChanged)) told.push(e.value);
          }),
        ],
      }),
      parent: host,
    });
    views.push(view);
    prefs.setPref('languageServers', false);
    expect(told).toEqual(['languageServers']);
    prefs.setPref('whitespace', true);
    expect(told).toEqual(['languageServers', 'whitespace']);
  });

  test('a change of a preference nobody defined is ignored by the editor', () => {
    const told: string[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = new EditorView({
      state: EditorState.create({
        doc: 'x',
        extensions: [
          prefs.prefExtensions(),
          EditorView.updateListener.of((update) => {
            if (update.transactions.length) told.push('update');
          }),
        ],
      }),
      parent: host,
    });
    views.push(view);
    window.dispatchEvent(new CustomEvent(prefs.PREF_EVENT, { detail: { name: 'nothing', on: true } }));
    expect(told).toEqual([]);
  });

  test('a destroyed editor no longer follows', () => {
    const view = open();
    const dispatch = vi.spyOn(view, 'dispatch');
    view.destroy();
    prefs.setPref('whitespace', true);
    expect(dispatch).not.toHaveBeenCalled();
  });

  test('the Vim preference loads the add-on once on, then every editor gets it', async () => {
    const view = open();
    expect(prefs.prefActive(view.state, 'vim')).toBe(false);
    prefs.setPref('vim', true);
    await vi.waitFor(() => expect(prefs.prefActive(view.state, 'vim')).toBe(true), { timeout: SLOW });
  });

  test('without a window the Vim add-on loads and nobody is told', async () => {
    const addons = await import('./addons');
    const vim = prefs.PREFS.get('vim');
    if (!vim?.extension) throw new Error('Vim has an extension');
    vi.stubGlobal('window', undefined);
    try {
      expect(vim.extension(true, {})).toEqual([]);
      await vi.waitFor(() => expect(addons.loadedAddon('vim')).not.toBeNull(), { timeout: SLOW });
      await Promise.resolve();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
