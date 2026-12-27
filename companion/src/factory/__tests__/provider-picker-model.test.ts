// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { FactoryModels, ProviderModel } from '@axiboard/shared/factory-types';
import { pickerView, loadedOf } from '../provider-picker-model';

const model = (over: Partial<ProviderModel> = {}): ProviderModel => ({
  id: 'acme/coder',
  name: 'Acme Coder',
  free: false,
  contextLength: 128_000,
  promptUsd: 0.4,
  completionUsd: 1.2,
  tools: true,
  structuredOutputs: true,
  ...over,
});
const list = (models: ProviderModel[], over: Partial<FactoryModels> = {}): FactoryModels => ({ models, readAt: '2026-12-18T10:00:00.000Z', stale: false, ...over });

describe('pickerView', () => {
  const models = list([model(), model({ id: 'beta/chat:free', name: 'Beta Chat', free: true, tools: false, expiresAt: '2026-12-31T00:00:00.000Z' })]);

  it('lists each model with its prices, its context and whether it can be chosen', () => {
    const view = pickerView(models, { freeOnly: false, query: '', current: 'acme/coder' });
    expect(view.rows).toEqual([
      {
        id: 'acme/coder',
        name: 'Acme Coder',
        input: '$0.40',
        output: '$1.20',
        context: '128k',
        tools: 'yes',
        chosen: true,
        button: 'Chosen',
        reason: null,
        expires: null,
      },
      {
        id: 'beta/chat:free',
        name: 'Beta Chat',
        input: 'free',
        output: 'free',
        context: '128k',
        tools: 'no',
        chosen: false,
        button: 'Choose',
        reason: 'This model cannot call tools, which a stage needs to read files and give its answer',
        expires: 'Expires 2026-12-31',
      },
    ]);
    expect(view.empty).toBeNull();
  });

  it('keeps the free models when asked, with the note about their data policy', () => {
    const view = pickerView(models, { freeOnly: true, query: '', current: null });
    expect(view.rows.map((row) => row.id)).toEqual(['beta/chat:free']);
    expect(view.freeNote).toMatch(/data policy is not guaranteed/);
    expect(pickerView(models, { freeOnly: false, query: '', current: null }).freeNote).toBeNull();
  });

  it('keeps the models whose name or id holds every word typed', () => {
    expect(pickerView(models, { freeOnly: false, query: 'CODER', current: null }).rows.map((row) => row.id)).toEqual(['acme/coder']);
  });

  it('says so when no model matches', () => {
    expect(pickerView(models, { freeOnly: false, query: 'zzz', current: null })).toMatchObject({ rows: [], empty: 'No model matches.' });
  });

  it('says when the list was read, and that it is an older copy', () => {
    expect(pickerView(models, { freeOnly: false, query: '', current: null }).copy).toMatch(/^Read /);
    expect(pickerView(list([], { stale: true }), { freeOnly: false, query: '', current: null }).copy).toMatch(/older copy/);
  });
});

describe('loadedOf', () => {
  it('is the list, or the words of the failure', () => {
    expect(loadedOf(list([]), null)).toEqual({ models: list([]) });
    expect(loadedOf(undefined, new Error('The list could not be read'))).toEqual({ error: 'The list could not be read' });
    expect(loadedOf(undefined, null)).toBeNull();
  });
});
