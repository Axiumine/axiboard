// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings search results: two groups, the words of the query marked, one running index over both.
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { SettingsSearchResults, mountSettingsSearchResults } from './SearchResults';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const entry = (title: string, description: string, where = 'Application') => ({ title, description, where });

test('both groups are drawn with their headings, the query marked and the index running on', () => {
  const lists = {
    titles: [entry('Theme', 'The colours of the app'), entry('Theme font', 'x', 'Fonts')],
    descriptions: [entry('Accent', 'Follows the theme colours')],
  };
  const { container } = render(<SettingsSearchResults lists={lists} query="theme" />);
  expect([...container.querySelectorAll('.settings-section-title')].map((el) => el.textContent)).toEqual(['Found in titles', 'Found in descriptions']);
  const buttons = [...container.querySelectorAll('button.settings-search-result')];
  expect(buttons.map((b) => b.getAttribute('data-index'))).toEqual(['0', '1', '2']);
  expect(buttons[1]?.querySelector('.settings-search-where')?.textContent).toBe('Fonts');
  expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['Theme', 'Theme', 'theme']);
  expect(buttons[2]?.querySelector('.settings-description')?.textContent).toBe('Follows the theme colours');
});

test('an empty or missing group is not drawn', () => {
  const { container } = render(<SettingsSearchResults lists={{ titles: [], descriptions: [entry('Only', 'one')] }} query="one" />);
  expect([...container.querySelectorAll('.settings-section-title')].map((el) => el.textContent)).toEqual(['Found in descriptions']);
  const none = render(<SettingsSearchResults lists={{}} query="" />);
  expect(none.container.innerHTML).toBe('');
});

test('mounting draws the results at once into the element', () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  mountSettingsSearchResults(el, { titles: [entry('Theme', 'd')] }, 'the');
  expect(el.querySelector('mark')?.textContent).toBe('The');
  mountSettingsSearchResults(el, { titles: [] }, 'the');
  expect(el.innerHTML).toBe('');
});
