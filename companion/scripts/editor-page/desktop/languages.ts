// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the desktop's sticky scroll asks of the desktop's languages.ts, which this page has not: the name of the language.
import { StateEffect, StateField } from '@codemirror/state';

export const setLanguageName = StateEffect.define<string | null>();

/** The name of the file's language as the status line and the sticky scroll read it; null for plain text. */
export const languageNameField = StateField.define<string | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setLanguageName)) return effect.value;
    return value;
  },
});
