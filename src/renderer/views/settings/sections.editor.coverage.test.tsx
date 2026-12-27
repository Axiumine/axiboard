// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings sections that draw themselves, Editor: a switch for each preference the editor has.
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropPage, resetPage, w } from './settings.scenarios';

vi.mock('../knowledge/agents', async () => (await import('./settings.scenarios')).factories.agents());

import { EditorFields, EditorSection } from './sections';
import { first, must } from '../../../../testing/must';

beforeEach(() => {
  resetPage();
});
afterEach(() => {
  cleanup();
  dropPage();
  vi.restoreAllMocks();
});

test('the editor section draws a switch for each preference the editor has; without a listener a switch still works', () => {
  expect(EditorFields({ prefs: [] })).toBeNull();
  expect(EditorFields({ prefs: [{ name: 'unknown', label: 'U', on: true }] })).toBeNull();
  const { container } = render(<EditorFields prefs={[{ name: 'minimap', label: 'Minimap', on: true }]} />);
  const box = container.querySelector<HTMLInputElement>('.sv-editor-pref');
  expect(box?.checked).toBe(true);
  box?.dispatchEvent(new Event('change', { bubbles: true }));
  const calls: unknown[][] = [];
  cleanup();
  const again = render(
    <EditorFields
      prefs={[{ name: 'minimap', label: 'Minimap', on: false }]}
      onToggle={(...args) => {
        calls.push(args);
      }}
    />,
  );
  const second = must(again.container.querySelector<HTMLInputElement>('.sv-editor-pref'));
  second.checked = true;
  second.dispatchEvent(new Event('change', { bubbles: true }));
  expect(calls).toEqual([['minimap', true]]);
});

test('the editor section without the editor is empty; with preferences none of which it knows it is hidden', () => {
  const none = render(<EditorSection />);
  expect(none.container.querySelector('#sv-editor')?.children).toHaveLength(0);
  cleanup();
  w.cmEditorPrefs = { names: () => ['other'], label: () => 'Other', get: () => true, set: vi.fn(), onChange: () => () => {} };
  const unknown = render(<EditorSection />);
  expect(first(unknown.container, '#sv-editor').hidden).toBe(true);
  delete w.cmEditorPrefs;
});

test("the editor section follows the editor's preferences and passes a switch on to it", () => {
  const listeners: (() => void)[] = [];
  const state: Record<string, boolean> = { minimap: true };
  const set = vi.fn((name: string, on: boolean) => {
    state[name] = on;
  });
  w.cmEditorPrefs = {
    names: () => ['minimap'],
    label: () => 'Minimap',
    get: (name: string) => state[name],
    set,
    onChange: (fn: () => void) => {
      listeners.push(fn);
      return () => {};
    },
  };
  const { container } = render(<EditorSection />);
  const box = must(container.querySelector<HTMLInputElement>('.sv-editor-pref'));
  box.checked = false;
  box.dispatchEvent(new Event('change', { bubbles: true }));
  expect(set).toHaveBeenCalledWith('minimap', false);
  state.minimap = true;
  listeners.forEach((l) => l());
  expect(box.checked).toBe(true);
  delete w.cmEditorPrefs;
});
