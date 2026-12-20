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
    return words.every(word => haystack.includes(word));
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

export { filterModels, priceText, contextText, copyText };
