// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { contextText, copyText, filterModels, priceText } from '../../../../shared/src/factory-model-list';
import { modelOf } from './provider.scenarios';

describe('the filter', () => {
  const models = [modelOf(), modelOf({ id: 'beta/chat:free', name: 'Beta Chat', free: true })];

  test('lets everything through with no words, and only free models when asked', () => {
    expect(filterModels(models, false, '')).toHaveLength(2);
    expect(filterModels(models, true, '').map(model => model.id)).toEqual(['beta/chat:free']);
  });

  test('keeps the models whose name or id holds every word, in any case', () => {
    expect(filterModels(models, false, 'CODER').map(model => model.id)).toEqual(['acme/coder']);
    expect(filterModels(models, false, 'beta free').map(model => model.id)).toEqual(['beta/chat:free']);
    expect(filterModels(models, false, 'acme beta')).toEqual([]);
  });
});

describe('the words of the list', () => {
  test('prices: free, unknown, zero, below a dollar and above', () => {
    expect(priceText(0.4, true)).toBe('free');
    expect(priceText(null, false)).toBe('?');
    expect(priceText(0, false)).toBe('$0');
    expect(priceText(0.4, false)).toBe('$0.40');
    expect(priceText(3, false)).toBe('$3.00');
  });

  test('context: unknown, tokens, thousands, millions', () => {
    expect(contextText(null)).toBe('?');
    expect(contextText(512)).toBe('512');
    expect(contextText(128_000)).toBe('128k');
    expect(contextText(1_000_000)).toBe('1M');
    expect(contextText(1_500_000)).toBe('1.5M');
  });

  test('the copy says when it was read, and that it is an older one', () => {
    expect(copyText('2026-12-18T10:00:00.000Z', false)).toMatch(/^Read /);
    expect(copyText('2026-12-18T10:00:00.000Z', false)).not.toMatch(/older copy/);
    expect(copyText('2026-12-18T10:00:00.000Z', true)).toMatch(/older copy/);
  });
});
