// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what was said begins with the app's name. No engine knows the word
// "Axiboard": they write it "A Seaboard", "Azi Bod", "Pazzi Bord". So the first
// words are compared by how they sound, joined together, and up to two
// differences are forgiven: at three, ordinary talk begins to call the app.

const NAME = 'axiboard';
const FORGIVEN = 2;
/** The engines cut the name in up to three words. */
const NAME_WORDS = 3;
/** What may be said before the name. */
const GREETINGS = new Set(['ehi', 'hey', 'ok']);
const WORD = /[^\s.,;:!?…]+/g;
const BETWEEN = /^[\s.,;:!?…]+/;

/** Letters that sound alike in Italian become one: "azi", "axi" and "apsi" differ by a letter at most, "board" and "bord" by none. */
const SOUNDS: readonly (readonly [RegExp, string])[] = [
  [/x|cs|ks|cks|gs|ts|z/g, 's'],
  [/ch|ck|c|q/g, 'k'],
  [/[yj]/g, 'i'],
  [/h/g, ''],
  [/ea|oa|ou|au/g, 'o'],
  [/(.)\1+/g, '$1'],
];

const letters = (word: string): string => word.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');

const soundOf = (word: string): string => SOUNDS.reduce((text, [from, to]) => text.replace(from, to), letters(word));

/** How many letters must change, be added or go to make `a` into `b`. */
function distance(a: string, b: string): number {
  // The row of the usual table for no letter of `a`: as many as the letters of `b` so far.
  let row = Array.from({ length: b.length + 1 }, (_, at) => at);
  for (const letter of a) {
    let diagonal = Infinity;
    let left = Infinity;
    row = row.map((above, at) => {
      const here = Math.min(above + 1, left + 1, diagonal + (letter === b.charAt(at - 1) ? 0 : 1));
      diagonal = above;
      left = here;
      return here;
    });
  }
  return Math.min(...row.slice(-1));
}

const NAME_SOUND = soundOf(NAME);

/** What was said after the app's name ('' when it was the name alone), or null when it was not called. */
export function afterName(text: string): string | null {
  const words = [...text.matchAll(WORD)];
  if (GREETINGS.has(letters(words[0]?.[0] ?? ''))) words.shift();
  let best = FORGIVEN + 1;
  let end = 0;
  let joined = '';
  for (const word of words.slice(0, NAME_WORDS)) {
    joined += word[0];
    const far = distance(soundOf(joined), NAME_SOUND);
    if (far >= best) continue;
    best = far;
    end = word.index + word[0].length;
  }
  return best > FORGIVEN ? null : text.slice(end).replace(BETWEEN, '').trim();
}
