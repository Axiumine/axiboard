// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How a sentence is read without a model, word by word: for the decisions
// (vocabulary.ts), the commands (grammar.ts) and the names (find.ts).

export type Words = readonly string[];

/** The words of a phrase, one space apart, without accents, capitals and punctuation. The letters of any other alphabet stay: they are words nobody knows. */
export const plain = (said: string): string =>
  said
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The longest word anyone says, and how many of a name. */
const NAME_LETTERS = 24;
const NAME_WORDS = 5;
/** A name as it can be said: its first words, with nothing between them. A session may have written it. */
export const sayable = (name: string): string =>
  (name.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
    .filter((word) => word.length <= NAME_LETTERS)
    .slice(0, NAME_WORDS)
    .join(' ');

/** Phrases to look for, the longest first: "claude code" comes before "claude". */
export const phrases = (...all: readonly string[]): Words[] => all.map((phrase) => plain(phrase).split(' ')).sort((a, b) => b.length - a.length);

/** The words after one of these phrases; null when they begin with none. */
export function past(words: Words, of: readonly Words[]): Words | null {
  const found = of.find((phrase) => phrase.every((word, index) => words[index] === word));
  return found ? words.slice(found.length) : null;
}

/** The words before one of these phrases; null when they end with none. */
export function upTo(words: Words, of: readonly Words[]): Words | null {
  const found = of.find((phrase) => phrase.every((word, index) => words[words.length - phrase.length + index] === word));
  return found ? words.slice(0, words.length - found.length) : null;
}

export const skip = (words: Words, of: readonly Words[]): Words => past(words, of) ?? words;

/** Without any of these before it, as many as there are; the last stays where nothing else would. */
export function without(words: Words, of: readonly Words[]): Words {
  const next = past(words, of);
  return next?.length ? without(next, of) : (next ?? words);
}
/** Whether one of these phrases is anywhere in it. */
export const hasAny = (words: Words, of: readonly Words[]): boolean => words.some((_, at) => past(words.slice(at), of) !== null);

/** Said around an answer or a request; nothing alone. */
export const AROUND = ['ok', 'okay', 'va bene', "d'accordo", 'certo', 'per favore', 'per piacere', 'grazie', 'sure', 'of course', 'all right', 'alright', 'fine', 'please', 'thanks', 'thank you', 'Axiboard'];
/** Said before one only: at the end, more was coming. */
export const BEFORE = ['allora', 'dai', 'bene', 'perfetto', 'assolutamente', 'ehi', 'hey', 'great', 'perfect', 'absolutely'];
