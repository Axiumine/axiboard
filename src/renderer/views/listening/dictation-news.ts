// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What to tell who dictates: why something was not done, and the words that are
// theirs to copy. DictationNotice.tsx shows it.
import { ObservableValue } from '../../state/observable';

/** Why, and the words that are the user's to copy, '' when there are none. */
export interface DictationNews {
  why: string;
  words: string;
}

export const dictationNews = new ObservableValue<DictationNews | null>(null);

/** The words stay on the page, after those that are there already. */
export function tellNews(why: string, words = ''): void {
  const before = dictationNews.get()?.words ?? '';
  dictationNews.set({ why, words: `${before} ${words}`.trim() });
}
