// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar under the search box (SearchActions.tsx): empty and hidden before a search, then what updateSearchActions put in the view.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { byId, instance } from '../../../../testing/must';
import { SearchActions } from './SearchActions';
import { searchActionsView } from './search-actions-view';

afterEach(() => {
  cleanup();
  searchActionsView.set({ barHidden: true, details: null });
});

const bar = (): HTMLElement => byId('search-actions');
const button = (id: string): HTMLButtonElement => instance(byId(id), HTMLButtonElement);

test('before a search the bar is hidden, its texts are empty, the restore button hidden and the stop button enabled', () => {
  render(<SearchActions />);
  expect(bar().hidden).toBe(true);
  expect(document.getElementById('search-actions-count')?.textContent).toBe('');
  expect(button('search-restore-btn').hidden).toBe(true);
  expect(button('search-restore-btn').hasAttribute('title')).toBe(false);
  expect(button('search-stop-btn').disabled).toBe(false);
  expect(button('search-stop-btn').hasAttribute('title')).toBe(false);
});

test('a search shows its count, the ones left out to bring back, and Stop for the running ones', () => {
  render(<SearchActions />);
  act(() => {
    searchActionsView.set({
      barHidden: false,
      details: {
        count: '3 sessions',
        restoreHidden: false,
        restoreText: '2 left out',
        restoreTitle: 'Bring them back',
        stopDisabled: false,
        stopText: 'Stop 1',
        stopTitle: 'Stop the running ones',
      },
    });
  });
  expect(bar().hidden).toBe(false);
  expect(document.getElementById('search-actions-count')?.textContent).toBe('3 sessions');
  expect(button('search-restore-btn')).toMatchObject({ hidden: false, textContent: '2 left out', title: 'Bring them back' });
  expect(button('search-stop-btn')).toMatchObject({ disabled: false, textContent: 'Stop 1', title: 'Stop the running ones' });
});

test('nothing left out hides the restore button, and no running session disables Stop; a search that ends keeps the texts', () => {
  render(<SearchActions />);
  const details = { count: '1 session', restoreHidden: true, restoreText: '', restoreTitle: '', stopDisabled: true, stopText: 'Stop', stopTitle: 'None running' };
  act(() => {
    searchActionsView.set({ barHidden: false, details });
  });
  expect(button('search-restore-btn').hidden).toBe(true);
  expect(button('search-stop-btn').disabled).toBe(true);
  act(() => {
    searchActionsView.set({ barHidden: true, details });
  });
  expect(bar().hidden).toBe(true);
  expect(document.getElementById('search-actions-count')?.textContent).toBe('1 session');
});
