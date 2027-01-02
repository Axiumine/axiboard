// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's API object: the language servers' switch it follows, the preferences it hands to Settings, the find keys and
// the packages the add-ons share. The editor behind it is the real one.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { EditorView } from '@codemirror/view';
import type { EditorApi } from '../app/page-vendors';
import { callArg } from '../../../testing/must';
import { clearApi, setApi } from '../../../testing/editor/window-api';
import { createEditorApi, EDITOR_SHARED_MODULES } from './codemirror-setup';
import { readPref, setPref } from './prefs';

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  clearApi();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('createEditorApi', () => {
  test("gives the editor's factories and helpers, and the packages the add-ons share", () => {
    const api = createEditorApi();
    const names: (keyof EditorApi)[] = [
      'createCodeEditor',
      'createPlanEditor',
      'createReadOnlyViewer',
      'createEditableViewer',
      'createMergeViewer',
      'createUnifiedMergeViewer',
      'cmHighlightLines',
      'cmSyntaxCheck',
      'cmOpenSearch',
      'cmOpenGotoLine',
      'cmFindNext',
      'cmGetText',
      'cmSetText',
      'cmEolChosen',
      'cmSetChangeBase',
      'cmDetectEol',
      'cmNormalizeEol',
    ];
    for (const name of names) {
      expect(api[name], name).toBeTypeOf('function');
    }
    expect(api.CMEditorView).toBe(EditorView);
    expect(Object.keys(EDITOR_SHARED_MODULES)).toContain('@codemirror/state');
  });

  test('finds the next match, or the previous one, of an editor that is on the page', () => {
    const api = createEditorApi();
    const detached = new EditorView({ doc: 'a b a' });
    expect(api.cmFindNext(detached)).toBe(false);
    expect(api.cmFindNext(detached, -1)).toBe(false);
    const host = document.createElement('div');
    document.body.append(host);
    const attached = new EditorView({ doc: 'a b a', parent: host });
    expect(api.cmFindNext(attached)).toBe(true);
    expect(api.cmFindNext(attached, -1)).toBe(true);
    attached.destroy();
    detached.destroy();
  });
});

describe("the language servers' switch", () => {
  test('is not followed in a window without the API, or whose API cannot tell', () => {
    createEditorApi();
    setApi({});
    createEditorApi();
    expect(readPref('languageServers')).toBe(true);
  });

  test('is followed once at the start, and again at every change main announces', async () => {
    let announce: (on: unknown) => void = () => {};
    const patchSetting = vi.fn();
    setApi({
      getLanguageServers: vi.fn(() => Promise.resolve(false)),
      onLanguageServersChanged: vi.fn((callback: (on: unknown) => void) => {
        announce = callback;
        return () => undefined;
      }),
      patchSetting,
    });
    createEditorApi();
    await vi.waitFor(() => expect(readPref('languageServers')).toBe(false));
    announce(true);
    expect(readPref('languageServers')).toBe(true);
    announce(true);
    expect(readPref('languageServers')).toBe(true);
    expect(patchSetting).not.toHaveBeenCalled();
  });

  test("keeps the window's choice when main cannot answer, and works without a change event", async () => {
    const getLanguageServers = vi.fn(() => Promise.reject(new Error('no main')));
    setApi({ getLanguageServers });
    createEditorApi();
    await vi.waitFor(() => expect(getLanguageServers).toHaveBeenCalled());
    expect(readPref('languageServers')).toBe(true);
  });
});

describe('the preferences of Settings › Editor', () => {
  test('list the names, label them and read, set and toggle them', () => {
    const prefs = createEditorApi().cmEditorPrefs;
    expect(prefs.names()).toEqual(expect.arrayContaining(['whitespace', 'minimap', 'stickyScroll', 'languageServers']));
    expect(prefs.label('minimap')).toBe('Minimap');
    expect(prefs.label('not-a-preference')).toBe('not-a-preference');
    expect(prefs.get('minimap')).toBe(true);
    prefs.set('minimap', false);
    expect(prefs.get('minimap')).toBe(false);
    prefs.toggle('minimap');
    expect(prefs.get('minimap')).toBe(true);
    const heard = vi.fn();
    const stop = prefs.onChange(heard);
    prefs.toggle('whitespace');
    expect(heard).toHaveBeenCalledWith('whitespace');
    stop();
  });

  test("follow the global settings of the main window, and save this window's choices when the settings hold none", () => {
    const patchSetting = vi.fn();
    setApi({ patchSetting });
    const prefs = createEditorApi().cmEditorPrefs;
    setPref('whitespace', true, { fromApp: true });
    prefs.sync({ editorPrefs: { whitespace: false, minimap: false } });
    expect(readPref('whitespace')).toBe(false);
    expect(readPref('minimap')).toBe(false);
    expect(patchSetting).not.toHaveBeenCalled();

    prefs.sync(undefined);
    expect(patchSetting).toHaveBeenCalledTimes(1);
    expect(callArg(patchSetting, 0, 0)).toBe('global');
    expect(callArg(patchSetting, 0, 1)).toHaveProperty('editorPrefs');
  });

  test('are synced in a window that cannot save them', () => {
    const prefs = createEditorApi().cmEditorPrefs;
    expect(() => prefs.sync({})).not.toThrow();
    setApi({});
    expect(() => prefs.sync({})).not.toThrow();
  });
});
