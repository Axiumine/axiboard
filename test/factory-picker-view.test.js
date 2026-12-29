// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/factory-picker-view.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const { pickerView, loadedOf } = require(paths.file('shared/src/factory-picker-view'));

const model = (over = {}) => ({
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
const list = (models, over = {}) => ({ models, readAt: '2026-12-18T10:00:00.000Z', stale: false, ...over });
describe('pickerView', () => {
  const models = list([model(), model({ id: 'beta/chat:free', name: 'Beta Chat', free: true, tools: false, expiresAt: '2026-12-31T00:00:00.000Z' })]);
  it('lists each model with its prices, its context and whether it can be chosen', () => {
    const view = pickerView(models, { freeOnly: false, query: '', current: 'acme/coder' });
    assert.deepStrictEqual(view.rows, [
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
    assert.strictEqual(view.empty, null);
  });
  it('keeps the free models when asked, with the note about their data policy', () => {
    const view = pickerView(models, { freeOnly: true, query: '', current: null });
    assert.deepStrictEqual(
      view.rows.map((row) => row.id),
      ['beta/chat:free'],
    );
    assert.match(view.freeNote, /data policy is not guaranteed/);
    assert.strictEqual(pickerView(models, { freeOnly: false, query: '', current: null }).freeNote, null);
  });
  it('keeps the models whose name or id holds every word typed', () => {
    assert.deepStrictEqual(
      pickerView(models, { freeOnly: false, query: 'CODER', current: null }).rows.map((row) => row.id),
      ['acme/coder'],
    );
  });
  it('says so when no model matches', () => {
    assert.partialDeepStrictEqual(pickerView(models, { freeOnly: false, query: 'zzz', current: null }), { rows: [], empty: 'No model matches.' });
  });
  it('says when the list was read, and that it is an older copy', () => {
    assert.match(pickerView(models, { freeOnly: false, query: '', current: null }).copy, /^Read /);
    assert.match(pickerView(list([], { stale: true }), { freeOnly: false, query: '', current: null }).copy, /older copy/);
  });
});
describe('loadedOf', () => {
  it('is the list, or the words of the failure', () => {
    assert.deepStrictEqual(loadedOf(list([]), null), { models: list([]) });
    assert.deepStrictEqual(loadedOf(undefined, new Error('The list could not be read')), { error: 'The list could not be read' });
    assert.strictEqual(loadedOf(undefined, null), null);
  });
});
