// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user wants told to a session, or asked of it, read without a model:
// "di' a Menu di fermarsi", "ask the login page session how long it takes".
// Where the name ends nobody says: each way to cut the sentence is tried on the
// names there are, and with none of them it is no message. Where two may be
// meant both are given, for the user to choose: a session may be called by its
// first prompt, with the name of another in it. The message is the rest, to the
// letter. Nothing is sent here: the user is asked first, as with any message
// (tools/sessions.ts).

import { afterName } from '../speech/wake';
import type { Finder } from './find';
import { CUT } from './grammar';
import { likeness, type Likeness } from './names';
import { AROUND, BEFORE, past, phrases, plain, without, type Words } from './words';

/** `session`: the words it was called with, and `name` what it is called. */
export interface Message { session: string; name: string; text: string }

const each = (first: readonly string[], second: readonly string[]): string[] => first.flatMap(one => second.map(two => `${one} ${two}`));

const CAN_YOU = phrases('puoi', 'mi puoi', 'potresti', 'can you', 'could you', 'would you');
const LEAD = [...CAN_YOU, ...phrases(...AROUND, ...BEFORE, 'adesso', 'ora', 'now', 'vorrei', 'voglio', 'I want to', 'I\'d like to')];
const TO = ['a', 'ad', 'al', 'allo', 'alla', 'all', 'ai', 'agli', 'alle'];
const NOTE = ['un messaggio', 'questo messaggio'];
const TELL = phrases(
  ...each(['di', 'dire', 'scrivi', 'scrivere', 'rispondi', 'rispondere', 'comunica', 'fai sapere', 'manda', 'mandare', ...each(['scrivi', 'manda', 'invia', 'mandare', 'inviare'], NOTE)], TO),
  'tell', 'say to', 'write to', 'reply to', 'message', 'send a message to', 'send this message to',
);
const ASK = phrases(...each(['chiedi', 'chiedere', 'domanda', 'domandare'], TO), 'ask');
/** Who speaks. */
const US = phrases('me', 'mi', 'us', 'noi');
/** These are nobody's name. */
const ANYONE = [...US, ...phrases(
  'him', 'her', 'them', 'it', 'lui', 'lei', 'loro', 'tutti', 'everyone', 'everybody', 'all',
  'this session', 'this one', 'the current session', 'questa sessione', 'questa qui', 'sessione corrente', 'sessione attuale',
)];
/** Not to be told, or told already: nothing to do, but still what is for someone else. */
const NOT = phrases('non', 'don\'t', 'do not', 'never');
const TOLD = phrases(...each(['ho detto', 'ho chiesto', 'ho scritto', 'hai detto', 'hai chiesto', 'hai scritto'], TO), 'I told', 'I asked', 'did you tell', 'did you ask');

/** Between the name and what is said: "di' a Menu | che | va bene". */
const LINKS = phrases('di', 'che', 'to', 'that');
const ORDERS = phrases('di', 'to');
/** Asked of someone, these are left out of the question: "ask Menu | whether | the tests pass". */
const WHETHER = phrases('se', 'if', 'whether');
/** No name goes on after these; after the others it may: "la migrazione | di | database". */
const ENDS = [...WHETHER, ...phrases('che', 'to', 'that')];
/** What a question begins with, and stays in it. */
const QUESTIONS = phrases(
  'che', 'a che', 'in che', 'di che', 'cosa', 'quanto', 'quanta', 'quanti', 'quante', 'quale', 'quali', 'a quale', 'quando', 'perche', 'dove', 'come', 'chi',
  'what', 'when', 'where', 'why', 'which', 'who', 'how',
);
/** Of the message, and not in it: "manda a Menu | un messaggio: | ciao". */
const A_MESSAGE = phrases(...NOTE, 'il messaggio', 'il seguente messaggio', 'a message', 'this message', 'the message');
const SAYING = phrases('che dice', 'che dica', 'dicendo', 'con scritto', 'saying', 'that says', 'which says');
/** In a name they are said and not written: "la migrazione del database". */
const SMALL = new Set('il lo la l i gli le un una di del dello della dell dei degli delle the a an of for'.split(' '));
/** Said with a name, and none of it: "the login page session", "quella del menu". */
const NOUNS = new Set('sessione session quella quello one'.split(' '));
const MAX_NAME_WORDS = 8;

/** A mark a name does not go on after. */
const STOP = /[:,;–—]|[.!?]\s/u;
/** What is between the name and the message, and of neither. A sign that begins the message stays: "-1", ".env". */
const BETWEEN = /^(?:[\s,:;–—]|[.!?](?=\s))+/u;

/** `gap`: what is between it and the word before. */
interface Token { word: string; end: number; gap: string }
/** One way to cut the sentence. `ends`: whether the words say that the name ends there, for sure or maybe. */
interface Cut { names: readonly string[]; text: string; ends: 'sure' | 'maybe' | null }
/** A cut whose name is a session's: all of it, or part of the names of these. */
interface Reading extends Cut { session: string; isWhole: boolean; called: readonly string[] }

/** The words as they are compared, each with its place in what was said. */
function tokensOf(text: string): Token[] {
  let before = 0;
  return [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map(({ 0: word, index }) => {
    const gap = text.slice(before, index);
    before = index + word.length;
    return { word: plain(word), end: before, gap };
  });
}
const wordsOf = (tokens: readonly Token[]): Words => tokens.map(({ word }) => word);

/** A name as it was said, and without what is said around names and in them. After a small word the name goes on: "la migrazione del". */
function namesIn(words: Words): string[] {
  if (words.slice(-1).some(word => SMALL.has(word))) return [words.join(' ')];
  const kept = words.filter(word => !SMALL.has(word));
  const own = kept.filter((word, at) => !NOUNS.has(word) || (at > 0 && at < kept.length - 1));
  return [words, own].filter(name => name.length > 0).map(name => name.join(' '));
}

/** How many words of the rest only say that a message comes. "Un messaggio di benvenuto" is what was said. */
function announced(rest: readonly Token[]): number {
  const words = wordsOf(rest);
  const after = past(words, A_MESSAGE);
  if (!after) return 0;
  const saying = past(after, SAYING);
  if (saying) return words.length - saying.length;
  const next = rest.at(words.length - after.length);
  return !next || after.length === 0 || STOP.test(next.gap) ? words.length - after.length : 0;
}

/** The word between the name and the message, when there is one. After a stop, or with more than a question to come, "se" is a condition, and of the message. */
function linkIn(rest: readonly Token[], isAsk: boolean): Words | null {
  // After a colon every word is of the message.
  if (rest.at(0)?.gap.includes(':')) return null;
  const isCondition = rest.some(({ gap }) => STOP.test(gap));
  return past(wordsOf(rest), isAsk ? [...ORDERS, ...(isCondition ? [] : WHETHER)] : LINKS);
}

/** Whether the words after a name say that it ends there. */
function endsAt(rest: readonly Token[], isAsk: boolean): Cut['ends'] {
  const words = wordsOf(rest);
  if (rest.slice(0, 1).some(({ gap }) => STOP.test(gap)) || past(words, isAsk ? ENDS : [...ENDS, ...A_MESSAGE])) return 'sure';
  return past(words, [...LINKS, ...QUESTIONS]) ? 'maybe' : null;
}

/** What is asked of a session, as a question: the word that made it one may be out of it. */
function asked(text: string, rest: readonly Token[], link: Words | null): string {
  const words = wordsOf(rest);
  const isQuestion = !rest.at(0)?.gap.includes(':') && (link ? !past(words, ORDERS) : !past(words, WHETHER));
  return isQuestion ? `${text.replace(/[.?]$/u, '')}?` : text;
}

/** What is told to whom, after the verb; null for any other sentence. */
function toldIn(sentence: string): { text: string; tokens: Token[]; isAsk: boolean } | null {
  const text = (afterName(sentence) ?? sentence).normalize('NFKC').trim();
  const all = tokensOf(text);
  const words = without(wordsOf(all), LEAD);
  const isAsk = past(words, ASK) !== null;
  const after = past(words, isAsk ? ASK : TELL);
  if (!after) return null;
  // "Can you tell Menu to stop?": the question is for Axiboard.
  const isForAxiboard = !isAsk && past(wordsOf(all), CAN_YOU);
  return { text: isForAxiboard ? text.replace(/\?$/u, '') : text, tokens: all.slice(all.length - after.length), isAsk };
}

/** Every way to cut a sentence that is for someone, the longest name first; none for any other sentence. */
function cutsOf(sentence: string): Cut[] {
  const told = toldIn(sentence);
  if (!told || CUT.test(told.text) || past(wordsOf(told.tokens), ANYONE)) return [];
  const { text, tokens, isAsk } = told;
  return tokens.slice(0, MAX_NAME_WORDS).flatMap((_, index): Cut[] => {
    const [name, rest] = [tokens.slice(0, index + 1), tokens.slice(index + 1)];
    const link = linkIn(rest, isAsk);
    const skipped = isAsk ? 0 : announced(rest);
    const last = tokens.at(index + (link ? rest.length - link.length : skipped));
    // With nothing after it there is no message.
    if (!last || last === tokens.at(-1)) return [];
    const said = text.slice(last.end).replace(BETWEEN, '').trim();
    return [{ names: namesIn(wordsOf(name)), text: isAsk ? asked(said, rest, link) : said, ends: endsAt(rest, isAsk) }];
  }).reverse();
}

/** The cut read as the name of a session; null when nothing is called so, or when part of a name is all there is and nothing says that it ends there. */
function readingOf(cut: Cut, titles: readonly string[]): Reading | null {
  const like = (wanted: Likeness): Reading | null => {
    const session = cut.names.find(name => titles.some(title => likeness(name, title) === wanted));
    return session === undefined ? null : { ...cut, session, isWhole: wanted === 'same', called: titles.filter(title => likeness(session, title) === wanted) };
  };
  return like('same') ?? (cut.ends ? like('part') : null);
}

/** Those that may be meant, the whole names first. */
function meant(readings: readonly Reading[]): Reading[] {
  const [whole, part] = [readings.filter(({ isWhole }) => isWhole), readings.filter(({ isWhole }) => !isWhole)];
  // Where a whole name ends for sure, what comes after is the message: only another whole name may go on.
  const sure = whole.findLastIndex(({ ends }) => ends === 'sure');
  if (sure >= 0) {
    const all = whole.slice(0, sure + 1);
    return all.filter((one, at) => !all.slice(at + 1).some(({ called }) => called.join('\n') === one.called.join('\n')));
  }
  const longest = whole.at(0);
  const other = part.findLast(({ ends }) => ends === 'sure') ?? part.at(0);
  if (!longest || !other) return [longest ?? other].filter(one => one !== undefined);
  const isShorter = readings.indexOf(other) > readings.indexOf(longest);
  const isNoOther = isShorter && (other.ends !== 'sure' || other.called.every(title => longest.called.includes(title)));
  return isNoOther ? [longest] : [longest, other];
}

/** The message in a sentence, and the session it is for: more than one where the words may mean either, none when it is no message, or no session is called so. */
export async function messagesIn(sentence: string, finder: Pick<Finder, 'find'>): Promise<Message[]> {
  const cuts = cutsOf(sentence);
  if (cuts.length === 0) return [];
  const { same, part } = await finder.find({ names: cuts.flatMap(({ names }) => names), kinds: ['session'], projectId: null });
  const titles = [...new Set([...same, ...part].map(({ name }) => name))];
  const readings = cuts.map(cut => readingOf(cut, titles)).filter(reading => reading !== null);
  return meant(readings).map(({ session, called, text }) => ({ session, name: called.length === 1 ? called.join('') : session, text }));
}

/** Whether a sentence is for someone else, or tells what was: no word in it is a wish of the user's for the voice. */
export function isForOthers(sentence: string): boolean {
  const words = without(without(plain(afterName(sentence) ?? sentence).split(' '), LEAD), NOT);
  const after = past(words, [...TOLD, ...TELL, ...ASK]);
  return after !== null && after.length > 0 && !past(after, US);
}
