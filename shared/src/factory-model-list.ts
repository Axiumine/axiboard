// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of OpenRouter's model list in the model picker: the filter, the prices and the age of the copy.
import type { ProviderModel } from './factory-types';

/** The models the filter lets through: free ones only when asked, and those whose name or id holds the words typed. */
function filterModels(models: readonly ProviderModel[], freeOnly: boolean, query: string): ProviderModel[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return models.filter((model) => {
    if (freeOnly && !model.free) return false;
    const haystack = `${model.name} ${model.id}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** A price in dollars per million tokens: 'free', '$0.40', or '?' when the provider gives none. */
function priceText(usd: number | null, free: boolean): string {
  if (free) return 'free';
  if (usd === null) return '?';
  if (usd === 0) return '$0';
  return `$${usd < 1 ? usd.toPrecision(2) : usd.toFixed(2)}`;
}

/** A context length in tokens: '128k', '1M', or '?'. */
function contextText(tokens: number | null): string {
  if (tokens === null) return '?';
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(1))}M`;
  return tokens >= 1000 ? `${Math.round(tokens / 1000)}k` : String(tokens);
}

/** When the list was read, and that it is an older copy when reading it again failed. */
function copyText(readAt: string, stale: boolean): string {
  return `Read ${new Date(readAt).toLocaleString()}${stale ? ' (older copy: reading the list again failed)' : ''}`;
}

/** The words of the model picker. */
const PICKER_TEXT = {
  title: 'Choose an OpenRouter model',
  all: 'All',
  freeOnly: 'Free only',
  filterLabel: 'Filter models',
  filter: 'Filter by name',
  refresh: 'Refresh',
  loading: 'Loading the models...',
  none: 'No model matches.',
  freeNote: "Free models: the provider's data policy is not guaranteed, and OpenRouter allows about 50 free requests a day.",
  noTools: 'This model cannot call tools, which a stage needs to read files and give its answer',
  choose: 'Choose',
  chosen: 'Chosen',
  close: 'Close',
  columns: ['Model', 'In $/M', 'Out $/M', 'Context', 'Tools'],
} as const;

/** When a model goes away, as the picker says it: the day. */
const expiresText = (expiresAt: string): string => `Expires ${expiresAt.slice(0, 10)}`;

export { PICKER_TEXT, contextText, copyText, expiresText, filterModels, priceText };
