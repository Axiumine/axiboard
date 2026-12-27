// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// languageSupport: a language add-on builds each of its languages once, the
// first time it is asked for, and has none for a name it does not know.
import { LanguageSupport, StreamLanguage } from '@codemirror/language';
import { expect, test, vi } from 'vitest';
import { languageSupport } from './language-support';

/** A language of no syntax, as many times as it is called for. */
const plain = () =>
  new LanguageSupport(
    StreamLanguage.define<null>({
      token: (stream) => {
        stream.skipToEnd();
        return null;
      },
    }),
  );

test('a language is built the first time it is asked for, and once', () => {
  const scss = plain();
  const sass = plain();
  const buildScss = vi.fn(() => scss);
  const buildSass = vi.fn(() => sass);
  const support = languageSupport({ scss: buildScss, sass: buildSass });
  expect(buildScss).not.toHaveBeenCalled();
  expect(support('scss')).toBe(scss);
  expect(support('scss')).toBe(scss);
  expect(buildScss).toHaveBeenCalledTimes(1);
  expect(buildSass).not.toHaveBeenCalled();
  expect(support('sass')).toBe(sass);
  expect(buildSass).toHaveBeenCalledTimes(1);
});

test('a name the add-on does not have gives null', () => {
  expect(languageSupport({})('php')).toBeNull();
});
