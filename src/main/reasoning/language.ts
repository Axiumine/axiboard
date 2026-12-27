// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a text is in Italian or in English, by the small words each is full
// of; null when it cannot be told, or it is another one. A plan is written in
// the language of who asked for it, and a model does not always do so.

import { plain } from '../voice/words';

export type Language = 'it' | 'en';
export const NAMES: Readonly<Record<Language, string>> = { it: 'Italian', en: 'English' };

const SMALL: Readonly<Record<Language, ReadonlySet<string>>> = {
  it: new Set(
    'il lo la gli le un una uno di del della dei delle degli da dal dalla in nel nella nei con su sul sulla per che e è non si mi ti ci come cosa quando se ma o anche questo questa quello quella sono ho hai fare fai devo voglio vorrei prima dopo poi senza ogni tutto tutti al alla ai alle'.split(' ').map(plain),
  ),
  en: new Set('the an of to and or is are be it its this that these those for with from on at by as not do does i you we my your how what when if but then than before after all each into want need should would can will without so'.split(' ')),
};

/** Words of the other language are in both: file names, commands. One has to be well ahead. */
const AHEAD = 2;

export function languageOf(text: string): Language | null {
  const words = plain(text).split(' ');
  const count = (language: Language): number => words.filter((word) => SMALL[language].has(word)).length;
  const [it, en] = [count('it'), count('en')];
  if (it >= en * AHEAD && it > 0) return 'it';
  return en >= it * AHEAD && en > 0 ? 'en' : null;
}
