// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PICKER_TEXT, contextText, copyText, expiresText, filterModels, priceText } from './factory-model-list';
import type { FactoryModels } from './factory-types';

// The list of OpenRouter's models a stage that runs on OpenCode picks from (the desktop's ModelPicker): the filter, the prices, the
// context, whether the model can call tools, and when it goes away.

type Loaded = { models: FactoryModels } | { error: string } | null;

/** What the list says now: the models, the words of the failure, or nothing yet. */
function loadedOf(models: FactoryModels | undefined, error: Error | null): Loaded {
  if (models) return { models };
  return error ? { error: error.message } : null;
}

type ModelRow = {
  id: string;
  name: string;
  input: string;
  output: string;
  context: string;
  tools: 'yes' | 'no';
  chosen: boolean;
  button: string;
  /** Why the model cannot be chosen, or null. */
  reason: string | null;
  expires: string | null;
};

type PickerView = { rows: ModelRow[]; empty: string | null; freeNote: string | null; copy: string };

/** The models the filter lets through, each as a row, with the note of the list: when it was read and what a free model costs in privacy. */
function pickerView(models: FactoryModels, filter: { freeOnly: boolean; query: string; current: string | null }): PickerView {
  const rows = filterModels(models.models, filter.freeOnly, filter.query).map((model): ModelRow => ({
    id: model.id,
    name: model.name,
    input: priceText(model.promptUsd, model.free),
    output: priceText(model.completionUsd, model.free),
    context: contextText(model.contextLength),
    tools: model.tools ? 'yes' : 'no',
    chosen: model.id === filter.current,
    button: model.id === filter.current ? PICKER_TEXT.chosen : PICKER_TEXT.choose,
    reason: model.tools ? null : PICKER_TEXT.noTools,
    expires: model.expiresAt === undefined ? null : expiresText(model.expiresAt),
  }));
  return { rows, empty: rows.length === 0 ? PICKER_TEXT.none : null, freeNote: filter.freeOnly ? PICKER_TEXT.freeNote : null, copy: copyText(models.readAt, models.stale) };
}

export type { Loaded, ModelRow, PickerView };
export { loadedOf, pickerView };
