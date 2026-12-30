// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what was said begins with the app's name. No engine knows the word
// "Axiboard": they write it "A Seaboard", "Azi Bod", "Pazzi Bord". So the first
// words are compared by how they sound. One word is forgiven two differences;
// words that are joined to make the name only one, since ordinary talk is full
// of words that come near it together ("ai bordi", "a board"). A call that is
// missed is said again: one that nobody made must not happen.

const NAME = 'axiboard';
const FORGIVEN_IN_A_WORD = 2;
const FORGIVEN_IN_JOINED_WORDS = 1;
/** The engines cut the name in up to three words. */
const NAME_WORDS = 3;
/** What may be said before the name. */
const GREETINGS = new Set(['ehi', 'hey', 'ok']);
/** Words that sound like the name, and are not it. */
const OTHER_WORDS = new Set(['aboard', 'baseboard', 'cardboard', 'dashboard', 'keyboard', 'onboard', 'pasteboard', 'seaboard', 'shipboard', 'washboard']);
/** Words that are no part of the name, whatever follows: "as I board", "ha sei bordi", "a six board meeting". */
const NEVER_JOINED = new Set(['as', 'ascii', 'assi', 'ha', 'hai', 'hazy', 'is', 'see', 'sei', 'si', 'six']);
/**
 * How what stands before "board" sounds where an engine cut the name there: "Axi", "Absi", "Taxi", "Pazzi", "A C". Any
 * other word is only itself, however little it differs: "easy board", "ask board members".
 */
const BEFORE_BOARD = /^[tp]?a[bp]?sis?$/;
/** A word as it is written, and as far as the first mark that ends it. The halves of "Axi-board" are two. */
const WORD = /[^\s.,;:!?…-]+/g;
const BETWEEN = /^[\s.,;:!?…-]+/;
/** What parts two words of a sentence, and not only two halves of a word. */
const PAUSE = /[^\s-]/;

/** Letters that sound alike in Italian become one: "azi", "axi" and "apsi" differ by a letter at most, "board" and "bord" by none. */
const SOUNDS: readonly (readonly [RegExp, string])[] = [
  // "A C board": the letter, by its name.
  [/cb/g, 'sib'],
  [/c(?=[eiy])/g, 's'],
  [/x|cs|ks|cks|gs|ts|z/g, 's'],
  [/ch|ck|c|q/g, 'k'],
  [/[yj]/g, 'i'],
  [/h/g, ''],
  [/ea|oa|ou|au/g, 'o'],
  [/(.)\1+/g, '$1'],
  // "Pazzi Bord" is how some voices are heard; "password" stays what it is.
  [/^pas(?=ib)/, 'as'],
];

/** A word as it is compared: small letters, no accents. */
const letters = (word: string): string =>
  word
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '');

const soundOf = (word: string): string => SOUNDS.reduce((text, [from, to]) => text.replace(from, to), word);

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

/** The words the name may be made of: the first ones, as far as a pause. */
function firstWords(text: string): { said: string; end: number }[] {
  const all = [...text.matchAll(WORD)].map((word) => ({ said: letters(word[0]), start: word.index, end: word.index + word[0].length }));
  if (GREETINGS.has(all[0]?.said ?? '')) all.shift();
  const pause = all.findIndex(({ end }, at) => PAUSE.test(text.slice(end, all[at + 1]?.start ?? text.length)));
  const beforePause = pause < 0 ? all : all.slice(0, pause + 1);
  return beforePause.slice(0, NAME_WORDS);
}

/** Whether these words, joined, may be the name cut before "board"; those cut elsewhere, "A Seaboard", say nothing here. */
function isCutThere(words: readonly string[], joined: string): boolean {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- an anchored pattern with nothing repeated, over three words at most
  const last = soundOf(words.slice(-1).join(''));
  return !last.startsWith('b') || BEFORE_BOARD.test(joined.slice(0, -last.length));
}

/** Whether these words, joined, are near enough to the name to be it; how far they are, or Infinity. */
function farFromName(words: readonly string[]): number {
  const [first = ''] = words;
  const isOneWord = words.length === 1;
  const sound = soundOf(words.join(''));
  const isOrdinary = isOneWord ? OTHER_WORDS.has(first) : words.some((word) => NEVER_JOINED.has(word)) || !isCutThere(words, sound);
  const forgiven = isOneWord ? FORGIVEN_IN_A_WORD : FORGIVEN_IN_JOINED_WORDS;
  const far = distance(sound, NAME_SOUND);
  return isOrdinary || far > forgiven ? Infinity : far;
}

/** What was said after the app's name ('' when it was the name alone), or null when it was not called. */
export function afterName(text: string): string | null {
  const words = firstWords(text);
  let best = Infinity;
  let end = 0;
  for (const [at, word] of words.entries()) {
    const far = farFromName(words.slice(0, at + 1).map(({ said }) => said));
    if (far >= best) continue;
    best = far;
    end = word.end;
  }
  return best === Infinity ? null : text.slice(end).replace(BETWEEN, '').trim();
}
