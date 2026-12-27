// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list is asked for: the filters as the options of a call, which are on, and clearing them.
import { describe, expect, test } from 'vitest';
import { anyOn, cleared, isOn, listOptions } from './filters';
import { emptyFilters } from './model';

describe('the options of a call', () => {
  test('with no filter on, only the state and the page', () => {
    expect(listOptions(emptyFilters(), 1)).toEqual({ state: 'opened', page: 1 });
  });

  test('each filter that is on is named, and the newest-first sort is left to main', () => {
    const filters = { ...emptyFilters('merged'), author: 'ann', assignee: 'None', reviewer: 'bob', labels: ['bug'], milestone: '1.0', draft: 'no' as const, target: 'main', search: 'cart', sort: 'updated-asc' };
    expect(listOptions(filters, 3)).toEqual({
      state: 'merged',
      page: 3,
      author: 'ann',
      assignee: 'None',
      reviewer: 'bob',
      labels: ['bug'],
      milestone: '1.0',
      draft: 'no',
      target: 'main',
      search: 'cart',
      sort: 'updated-asc',
    });
  });
});

describe('which filters are on', () => {
  test('a text, a list, a draft choice and a sort each count when they are not the empty one', () => {
    const base = emptyFilters();
    expect(isOn(base, 'author')).toBe(false);
    expect(isOn({ ...base, author: 'ann' }, 'author')).toBe(true);
    expect(isOn({ ...base, labels: ['bug'] }, 'labels')).toBe(true);
    expect(isOn(base, 'labels')).toBe(false);
    expect(isOn({ ...base, sort: 'created-asc' }, 'sort')).toBe(true);
    expect(isOn(base, 'sort')).toBe(false);
    expect(isOn({ ...base, draft: 'yes' }, 'draft')).toBe(true);
  });

  test('the search counts as a filter, the sort and the state do not', () => {
    expect(anyOn(emptyFilters())).toBe(false);
    expect(anyOn({ ...emptyFilters(), search: 'x' })).toBe(true);
    expect(anyOn({ ...emptyFilters('closed'), sort: 'created-asc' })).toBe(false);
    expect(anyOn({ ...emptyFilters(), target: 'main' })).toBe(true);
  });

  test('clearing keeps the state and the sort', () => {
    const filters = { ...emptyFilters('merged'), author: 'ann', labels: ['bug'], search: 'x', sort: 'created-asc' };
    expect(cleared(filters)).toEqual({ ...emptyFilters('merged'), sort: 'created-asc' });
  });
});
