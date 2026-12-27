// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user said just now, read for one question alone: did they ask for
// this themselves? It never works out what a sentence means. A denial, a
// question, or a word nobody expects there is enough for a no, and a no only
// means that they are asked first (conversation.ts).

import { AROUND, BEFORE, plain } from './words';

/** The words of these phrases, each one alone. */
const each = (...phrases: readonly string[]): ReadonlySet<string> => new Set(phrases.flatMap((phrase) => plain(phrase).split(' ')));

/** What denies something, or puts it off: which part of the sentence, nobody works out. */
const DENIES = each('non no not never nor neither nessun nessuno nessuna mai niente nulla senza without nothing nobody none cannot invece instead anziche dont doesnt didnt isnt arent wasnt wont cant couldnt wouldnt shouldnt mustnt havent hasnt');
/** The same, by how the word begins. */
const DENYING = ['evit', 'avoid'];
/** "don't" is also heard as "don t". */
const DENIED_APART = each('don doesn didn isn aren wasn won can couldn wouldn shouldn mustn haven hasn');

/** What a question begins with. Not "can you" and "puoi", which ask for something; nor "when" and "quando", which say when to do it. */
const ASKS = each('che chi cosa dove come perche ho hai ha abbiamo sono c ci how which what who whose where why whether is are was were do does did has have am');
const ASKING = ['quant', 'qual', 'esist'];
const POLITE = [...AROUND, ...BEFORE, 'e', 'ma', 'and', 'but', 'so', 'quindi'].map(plain).sort((a, b) => b.length - a.length);

/** What is said around a request for what is in front of the user. A word that is not here may be the name of something else. */
const EXPECTED = each(
  ...AROUND,
  ...BEFORE,
  'il lo la l i gli le un uno una the a an some',
  'questo questa quest quello quella this that it its here qui qua there',
  'mio mia miei mie my mi me ti you i io we us noi ci si',
  'in nel nella nello nelle nei negli su sul sulla sullo di del della dello delle dei d per a al alla allo alle ai con da dal dalla to into on onto of for with at from inside',
  'e ed che and or o se if so then poi quindi also anche',
  'vorrei voglio volevo puoi potresti riesci can could would will like want need to please',
  'ora adesso subito dopo appena quando now later when as soon once una volta just',
  'e ha hanno ho sia stato is has been s ll finito finita finisce finira fine termina terminato terminata fatto fatta pronto pronta done finished finishes ready end ends ended needs bisogno serve aspetta waits waiting lavoro lavorare work working',
  'sessione session progetto project claude codex opencode open code cli agente agent',
  'nota note notes appunti appunto bozza draft testo text messaggio message prompt blocco pad riga line cosa something',
  'aggiungi aggiungere metti mettere fai fammi fare prendi prepara scrivi scrivimi lascia add put take make leave write prepare',
  'dice dica dire dicendo detto scritto says say saying said con scritto that reads know',
  'altra altro nuova nuovo vuota vuoto new another empty blank fresh more ancora again',
);

/** As it was written, but for what a model writes otherwise without a meaning: capitals, spaces and the curl of a quote. */
const written = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
const isOfAWord = (letter: string | undefined): boolean => letter !== undefined && /[\p{L}\p{N}]/u.test(letter);

/** Shorter than this, a word is found in many others. */
const WHOLE = 5;
const joined = (words: string): string => words.replaceAll(' ', '');

/** The beginning of a word, or of several, as `plain` writes them: "impostazion" is any of its forms. */
export type Stems = readonly string[];

/** Without the phrases it begins with, one after the other. Both have a space before and after each word. */
function withoutFirst(words: string, phrases: readonly string[]): string {
  const first = phrases.find((phrase) => words.startsWith(` ${phrase} `));
  return first === undefined ? words : withoutFirst(words.slice(first.length + 1), phrases);
}

/** How a user asks for a thing: that something be done, then to what, with nothing in between that says another thing. */
export interface Request {
  verbs: readonly string[];
  between: readonly string[];
  things: readonly string[];
}

export class Said {
  readonly #written: string;
  /** Its words, with a space before and after each. */
  readonly #words: string;

  constructor(said = '') {
    this.#written = written(said);
    this.#words = ` ${plain(said)} `;
  }

  /** Whether it can ask for something to be done at all: it denies nothing, and is no question. */
  mayAsk(): boolean {
    const [first = ''] = withoutFirst(this.#words, POLITE).trim().split(' ');
    return !this.#denies() && !ASKS.has(first) && !ASKING.some((beginning) => first.startsWith(beginning));
  }

  /** Whether one of these is in it. */
  names(any: Stems): boolean {
    return any.some((beginning) => this.#words.includes(` ${beginning}`));
  }

  /** Whether a name is in it, whole. The words may have been heard apart, as "open code". */
  has(name: string): boolean {
    const words = plain(name);
    return words !== '' && (this.#words.includes(` ${words} `) || (words.length >= WHOLE && joined(this.#words).includes(joined(words))));
  }

  /** Whether a text is a stretch of it, from a word to a word, with the same signs: words picked here and there may say the opposite. */
  quotes(text: string): boolean {
    // A full stop that ends it is the model's.
    const given = written(text).replace(/\.$/, '');
    if (given === '') return false;
    for (let at = this.#written.indexOf(given); at >= 0; at = this.#written.indexOf(given, at + 1)) {
      if (!isOfAWord(this.#written[at - 1]) && !isOfAWord(this.#written[at + given.length])) return true;
    }
    return false;
  }

  /** Whether this is asked for in it, once the names in it are taken out. */
  asksFor({ verbs, between, things }: Request, names: readonly string[]): boolean {
    const words = this.#without(names);
    const afterVerbs = verbs.flatMap((verb) => words.split(` ${verb} `).slice(1));
    return afterVerbs.some((after) => {
      const rest = withoutFirst(` ${after} `, between);
      return things.some((thing) => rest.startsWith(` ${thing} `));
    });
  }

  /** Whether all of it, but for `known`, only asks for something: with any other word, it may be about something that is not in front of the user. */
  isAllExpected(action: Stems, known: readonly string[]): boolean {
    const rest = this.#without(known).trim();
    const asked = action.flatMap((beginning) => beginning.split(' '));
    return rest === '' || rest.split(' ').every((word) => EXPECTED.has(word) || asked.some((beginning) => word.startsWith(beginning)));
  }

  #without(names: readonly string[]): string {
    return names
      .map(plain)
      .filter(Boolean)
      .reduce((words, name) => words.replace(` ${name} `, ' '), this.#words);
  }

  #denies(): boolean {
    const words = this.#words.trim().split(' ');
    return words.some((word, at) => DENIES.has(word) || DENYING.some((beginning) => word.startsWith(beginning)) || (words[at + 1] === 't' && DENIED_APART.has(word)));
  }
}
