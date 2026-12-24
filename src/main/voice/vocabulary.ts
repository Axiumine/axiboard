// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The few things the user can say that decide something: yes, no, do it, guide
// me, pause, resume, stop, cancel, take a step out, explain better, undo, and
// which one of a list. In Italian and in English, by a table and never by a
// model. A phrase counts only when all of it is in the table: "stop" does, "stop
// yesterday's test" does not. In doubt it is no answer, and goes on to the model
// as anything else that is said: a yes that was not heard is said again, one
// that was not meant is done.

import { keysOf } from '../../common/unknown-values';

/** What was said, as one decision. What it does depends on what is open (spoken-control.ts). */
export type Control =
  | { kind: 'yes' | 'no' | 'do-it' | 'guide' | 'pause' | 'resume' | 'stop' | 'cancel' | 'explain' }
  | { kind: 'undo' }
  | { kind: 'remove-step'; step: number }
  | { kind: 'pick'; place: number };

export type Word = Exclude<Control['kind'], 'remove-step' | 'pick'>;

/**
 * As they are said. What only shows that one listens ("ok", "certo", "sure") is
 * no yes: it is with the words that may go around an answer, below. Nor is what
 * may be said to let the other speak ("vai", "go ahead") or to leave the choice
 * ("fai tu"). A "don't" alone is not here either: "don't stop" would be a stop.
 */
const PHRASES: Readonly<Record<Word, readonly string[]>> = {
  yes: [
    'sì', 'confermo', 'approvo', 'sono d\'accordo', 'procedi', 'procedi pure',
    'yes', 'yeah', 'yep', 'I confirm', 'confirmed', 'I approve', 'approved', 'I agree', 'agreed', 'proceed',
  ],
  no: [
    'no', 'non farlo', 'non procedere', 'non sono d\'accordo', 'non confermo', 'non approvo', 'non ora', 'non adesso', 'rifiuto',
    'nope', 'don\'t do it', 'do not do it', 'I don\'t agree', 'I do not agree', 'I disagree', 'not now',
  ],
  'do-it': [
    'fallo', 'fallo tu', 'fallo pure', 'fallo pure tu', 'fallo adesso', 'fallo ora', 'fallo subito', 'pensaci tu',
    'do it', 'you do it', 'do it for me', 'do it yourself', 'do it now',
  ],
  guide: ['guidami', 'guidami tu', 'guidami passo passo', 'guidami passo per passo', 'guide me', 'guide me through it', 'walk me through it'],
  pause: [
    'pausa', 'metti in pausa', 'fai una pausa', 'aspetta', 'aspetta un attimo', 'aspetta un momento', 'un attimo', 'un momento',
    'pause', 'pause it', 'wait', 'wait a moment', 'wait a second', 'hold on', 'one moment',
  ],
  resume: ['riprendi', 'riprendi pure', 'continua', 'continua pure', 'vai avanti', 'resume', 'continue', 'go on', 'carry on', 'keep going'],
  stop: [
    'stop', 'fermati', 'ferma', 'fermo', 'ferma tutto', 'fermati subito', 'fermati adesso', 'basta', 'basta così',
    'stop it', 'stop now', 'stop everything', 'stop right there', 'stop right now',
  ],
  cancel: [
    'annulla', 'annulla tutto', 'annullalo', 'lascia stare', 'lascia perdere',
    'cancel', 'cancel it', 'cancel that', 'cancel everything', 'never mind', 'forget it',
  ],
  undo: [
    'annulla l\'ultima cosa', 'annulla l\'ultima cosa che hai fatto', 'annulla l\'ultima modifica', 'annulla l\'ultima azione',
    'undo', 'undo it', 'undo that', 'undo the last thing', 'undo the last thing you did', 'undo the last change', 'undo the last action',
  ],
  explain: [
    'spiega', 'spiega meglio', 'spiegami', 'spiegami meglio', 'spiegati meglio', 'spiegamelo meglio', 'spiega di nuovo', 'puoi spiegare meglio',
    'puoi spiegarmi meglio', 'puoi spiegarmelo meglio', 'non ho capito',
    'explain', 'explain better', 'explain it better', 'explain more', 'explain again', 'explain it again', 'can you explain better',
    'can you explain it better', 'I don\'t understand', 'I didn\'t understand',
  ],
};
/** Said around an answer; no answer alone. */
const AROUND = [
  'ok', 'okay', 'va bene', 'd\'accordo', 'certo', 'per favore', 'per piacere', 'grazie', 'sure', 'of course', 'all right', 'alright', 'fine', 'please', 'thanks', 'thank you', 'Axiboard',
];
/** Said before an answer only: at the end, more was coming. */
const BEFORE = ['allora', 'dai', 'bene', 'perfetto', 'assolutamente', 'ehi', 'hey', 'great', 'perfect', 'absolutely'];

/** The words of a phrase, one space apart, without accents, capitals and punctuation. The letters of any other alphabet stay: they are words nobody knows. */
const plain = (said: string): string =>
  said.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

type Around = 'around' | 'before';
const MEANINGS: ReadonlyMap<string, Word | Around> = new Map([
  ...keysOf(PHRASES).flatMap(word => PHRASES[word].map((phrase): [string, Word] => [plain(phrase), word])),
  ...AROUND.map((phrase): [string, Around] => [plain(phrase), 'around']),
  ...BEFORE.map((phrase): [string, Around] => [plain(phrase), 'before']),
]);
const LONGEST = Math.max(...[...MEANINGS.keys()].map(phrase => phrase.split(' ').length));
/** Longer than this it is a speech, whatever its words. */
const MAX_CHARS = 120;

type Words = readonly string[];
const split = (phrases: readonly string[]): string[][] => phrases.map(phrase => phrase.split(' '));
const CARDINALS = split(['uno one', 'due two', 'tre three', 'quattro four', 'cinque five', 'sei six', 'sette seven', 'otto eight', 'nove nine', 'dieci ten', 'undici eleven', 'dodici twelve']);
const ORDINALS = split([
  'primo prima first', 'secondo seconda second', 'terzo terza third', 'quarto quarta fourth', 'quinto quinta fifth', 'sesto sesta sixth', 'settimo settima seventh',
  'ottavo ottava eighth', 'nono nona ninth', 'decimo decima tenth', 'undicesimo undicesima eleventh', 'dodicesimo dodicesima twelfth',
]);
const DIGITS = /^([1-9]\d?)(?:o|a|st|nd|rd|th)?$/;
const REMOVE = split(['togli', 'rimuovi', 'elimina', 'leva', 'cancella', 'remove', 'delete', 'drop', 'take out']);
const STEP = split(['passo', 'passaggio', 'punto', 'step']);
const NUMBER = split(['numero', 'number']);
const THE = split(['il', 'lo', 'la', 'the']);
const THAT = split(['il', 'la', 'quello', 'quella', 'the']);
const ONE = split(['one']);

/** The words after one of these phrases; null when they begin with none. */
function past(words: Words, phrases: readonly Words[]): Words | null {
  const found = phrases.find(phrase => phrase.every((word, index) => words[index] === word));
  return found ? words.slice(found.length) : null;
}
const skip = (words: Words, phrases: readonly Words[]): Words => past(words, phrases) ?? words;

/** A number written in digits, or with one of the words of `names`; null for any other word. */
function numberIn(word: string, names: readonly Words[]): number | null {
  const digits = DIGITS.exec(word)?.[1];
  if (digits) return Number(digits);
  const index = names.findIndex(same => same.includes(word));
  return index < 0 ? null : index + 1;
}

/** What the first words say, and the words after them; null when nobody knows them. */
interface Heard { said: Control | Around; rest: Words }

/** "Togli il passo numero 3", "remove the third step". */
function removeIn(words: Words): Heard | null {
  const named = past(words, REMOVE);
  if (!named) return null;
  const from = skip(named, THE);
  const afterNoun = past(from, STEP);
  const [word = '', ...left] = afterNoun ? skip(afterNoun, [...NUMBER, ['n']]) : from;
  const rest = afterNoun ? left : past(left, STEP);
  const step = numberIn(word, CARDINALS) ?? numberIn(word, ORDINALS);
  return step === null || !rest ? null : { said: { kind: 'remove-step', step }, rest };
}

/** "Number three", "quella numero 2". */
function pickByNumber(words: Words): Heard | null {
  const [word = '', ...rest] = past(skip(words, THAT), NUMBER) ?? [];
  const place = numberIn(word, CARDINALS);
  return place === null ? null : { said: { kind: 'pick', place }, rest };
}

/** "La seconda", "the first one". A bare "tre" or "prima" may be about anything. */
function pickByPlace(words: Words): Heard | null {
  const from = past(words, THE);
  const [word = '', ...left] = from ?? words;
  const rest = from ? skip(left, ONE) : past(left, ONE);
  const place = numberIn(word, ORDINALS);
  return place === null || !rest ? null : { said: { kind: 'pick', place }, rest };
}

function phraseIn(words: Words): Heard | null {
  for (let length = Math.min(LONGEST, words.length); length > 0; length -= 1) {
    const meaning = MEANINGS.get(words.slice(0, length).join(' '));
    if (!meaning) continue;
    return { said: meaning === 'around' || meaning === 'before' ? meaning : { kind: meaning }, rest: words.slice(length) };
  }
  return null;
}

/** All that is said, phrase after phrase; null when a word is in none, or the last one only comes before others. */
function phrasesIn(words: Words): Control[] | null {
  const controls: Control[] = [];
  let left = words;
  while (left.length) {
    const heard = removeIn(left) ?? pickByNumber(left) ?? pickByPlace(left) ?? phraseIn(left);
    if (!heard || (heard.said === 'before' && !heard.rest.length)) return null;
    if (typeof heard.said === 'object') controls.push(heard.said);
    left = heard.rest;
  }
  return controls;
}

/** What may be said together with something that says less: "yes, do it" is a "do it", "no, wait" a "wait". Any other two are no answer. */
const SAYS_ALSO: Partial<Record<Control['kind'], readonly Control['kind'][]>> = {
  'do-it': ['yes'], guide: ['yes'], resume: ['yes'], stop: ['no', 'cancel', 'pause'], cancel: ['no'], pause: ['no'],
};

/** The one that says all the others do; null when they do not go together. */
function togetherOf(controls: readonly Control[]): Control | null {
  const covers = ({ kind }: Control): boolean => controls.every(other => other.kind === kind || SAYS_ALSO[kind]?.includes(other.kind));
  const first = controls.find(covers);
  const hasNumber = first?.kind === 'remove-step' || first?.kind === 'pick';
  return hasNumber && controls.length > 1 ? null : first ?? null;
}

/** A question, a voice that trails off, or one that was cut: whoever said it had not decided. */
const IN_DOUBT = /[?…]|\.{2}|(?:[,\-–—]\s*$)/u;
/** Said with a doubt too, these do no harm. */
const SAFE: ReadonlySet<Control['kind']> = new Set(['stop', 'pause', 'explain']);

/** The decision a whole phrase says, or null when it says none, or more, or not surely. */
export function controlIn(said: string): Control | null {
  if (said.length > MAX_CHARS) return null;
  const control = togetherOf(phrasesIn(plain(said).split(' ')) ?? []);
  return control && IN_DOUBT.test(said) && !SAFE.has(control.kind) ? null : control;
}
