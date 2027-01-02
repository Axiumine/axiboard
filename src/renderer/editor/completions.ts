// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The suggestions of an editor as one list. The editor of a paired device is built with it too
// (companion/scripts/editor-page/desktop-parts.mjs).
import { completeAnyWord, completeFromList } from '@codemirror/autocomplete';
import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete';
import { maybe } from '../../common/maybe';

/**
 * The suggestions of every source at the cursor (the language's, then the
 * words of the file) as one list, each name once: a function the language
 * knows is not offered again as a plain word.
 */
async function mergedCompletions(context: CompletionContext): Promise<CompletionResult | null> {
  const sources = context.state
    .languageDataAt<CompletionSource | readonly (string | Completion)[]>('autocomplete', context.pos)
    .map((source) => (typeof source === 'function' ? source : completeFromList(source)))
    // The words last, so that a name keeps the language's kind and details.
    // (Booleans, subtracted as 0 and 1.)
    .sort((a, b) => Number(a === completeAnyWord) - Number(b === completeAnyWord));
  const results = (
    await Promise.all(
      sources.map((source) =>
        Promise.resolve()
          .then(() => source(context))
          .catch(() => null),
      ),
    )
  ).filter((result): result is CompletionResult => !!(result && maybe(result.options)?.length));
  const [first] = results;
  if (!first) return null;
  const { from } = first;
  const seen = new Set<string>();
  const options: Completion[] = [];
  for (const result of results) {
    if (result.from !== from) continue;
    for (const option of result.options) {
      if (seen.has(option.label)) continue;
      seen.add(option.label);
      options.push(option);
    }
  }
  return { from, options };
}

export { mergedCompletions };
