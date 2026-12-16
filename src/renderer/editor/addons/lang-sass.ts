// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language of its own Lezer grammar, loaded the first time a file of it is
// shown (editor/languages.mjs). Generated alike for each grammar: see
// editor/addons/languages.mjs for the legacy modes.
import { sass } from '@codemirror/lang-sass';
import { languageSupport } from '../language-support';

const support = languageSupport({
  scss: () => sass(),
  sass: () => sass({ indented: true }),
});

export { support };
