// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language of its own Lezer grammar, loaded the first time a file of it is
// shown (editor/languages.mjs). Generated alike for each grammar: see
// editor/addons/languages.mjs for the legacy modes.
import { sass } from '@codemirror/lang-sass';

const LANGUAGES: Record<string, () => import('@codemirror/language').LanguageSupport> = {
  scss: () => sass(),
  sass: () => sass({ indented: true }),
};
const made = new Map<string, import('@codemirror/language').LanguageSupport>();

function support(name: string): import('@codemirror/language').LanguageSupport | null {
  if (!LANGUAGES[name]) return null;
  if (!made.has(name)) made.set(name, LANGUAGES[name]());
  return made.get(name)!;
}

export { support };
