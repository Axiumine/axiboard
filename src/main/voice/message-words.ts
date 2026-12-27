// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user wants told to a session, or asked of it, read without a model:
// "di' a Menu di fermarsi", "ask the login page session how long it takes".
// Where the name ends nobody says: each way to cut the sentence is tried on the
// names there are, and with none of them it is no message. Where two may be
// meant both are given, for the user to choose: a session may be called by its
// first prompt, with the name of another in it. The message is the rest, to the
// letter; when a name is all there is, the user is asked what to say. Nothing is
// sent here: the user is asked first, as with any message (tools/sessions.ts).

import { afterName } from '../speech/wake';
import type { Finder, Thing } from './find';
import { wasCut } from './grammar';
import { likeness, type Likeness } from './names';
import { AROUND, BEFORE, past, phrases, plain, without, type Words } from './words';

/** `session`: the words it was called with; `id`: the one it is, where one alone is called so. */
export interface Message {
  session: string;
  id?: string;
  text: string;
}
/** What a sentence that is for a session comes to. */
export type Told =
  | { is: 'message'; message: Message }
  | { is: 'several'; choices: readonly (Pick<Thing, 'name' | 'where'> & { message: Message })[] }
  /** A name, and nothing to say to it. */
  | { is: 'no-text'; name: string };

const each = (first: readonly string[], second: readonly string[]): string[] => first.flatMap((one) => second.map((two) => `${one} ${two}`));

const CAN_YOU = phrases('puoi', 'mi puoi', 'potresti', 'can you', 'could you', 'would you');
const LEAD = [...CAN_YOU, ...phrases(...AROUND, ...BEFORE, 'adesso', 'ora', 'now', 'vorrei', 'voglio', 'I want to', "I'd like to")];
const TO = ['a', 'ad', 'al', 'allo', 'alla', 'all', 'ai', 'agli', 'alle'];
const NOTE = ['un messaggio', 'questo messaggio'];
/** The verb already says that a message comes. */
const SEND = phrases(...each(['manda', 'mandare', ...each(['scrivi', 'manda', 'invia', 'mandare', 'inviare'], NOTE)], TO), 'send a message to', 'send this message to');
const TELL = [...SEND, ...phrases(...each(['di', 'dire', 'scrivi', 'scrivere', 'rispondi', 'rispondere', 'comunica', 'fai sapere'], TO), 'tell', 'say to', 'write to', 'reply to', 'message')];
const ASK = phrases(...each(['chiedi', 'chiedere', 'domanda', 'domandare'], TO), 'ask');
/** These are nobody's name. */
const ANYONE = phrases('me', 'mi', 'us', 'noi', 'him', 'her', 'them', 'it', 'lui', 'lei', 'loro', 'tutti', 'everyone', 'everybody', 'all');
/** Nor are these, which are the session in front; it is asked for by words that say so (tools/named.ts). */
const IN_FRONT = phrases('this session', 'this one', 'the current session', 'questa sessione', 'questa qui', 'sessione corrente', 'sessione attuale');
const THE_ONE_IN_FRONT = 'this session';

/** Between the name and what is said: "di' a Menu | che | va bene". */
const LINKS = phrases('di', 'che', 'to', 'that');
const ORDERS = phrases('di', 'to');
/** Asked of someone, these are left out of the question: "ask Menu | whether | the tests pass". */
const WHETHER = phrases('se', 'if', 'whether');
/** No name goes on after these; after the others it may: "la migrazione | di | database". */
const ENDS = [...WHETHER, ...phrases('che', 'to', 'that')];
/** What a question begins with, and stays in it. */
const QUESTIONS = phrases('che', 'a che', 'in che', 'di che', 'cosa', 'quanto', 'quanta', 'quanti', 'quante', 'quale', 'quali', 'a quale', 'quando', 'perche', 'dove', 'come', 'chi', 'what', 'when', 'where', 'why', 'which', 'who', 'how');
/** Of the message, and not in it: "manda a Menu | un messaggio: | ciao". */
const A_MESSAGE = phrases(...NOTE, 'il messaggio', 'il seguente messaggio', 'il messaggio seguente', 'a message', 'this message', 'the message');
const THE_MESSAGE = phrases('il messaggio');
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
interface Token {
  word: string;
  end: number;
  gap: string;
}
/** One way to cut the sentence. `ends`: whether the words say that the name ends there, for sure or maybe. */
interface Cut {
  names: readonly string[];
  text: string;
  ends: 'sure' | 'maybe' | null;
}
/** A cut whose name is that of these sessions: all of it, or part. */
interface Reading extends Cut {
  session: string;
  isWhole: boolean;
  called: readonly Thing[];
  first: Thing;
}
/** What is told to whom, after the verb. `isSent`: the verb says that it is a message. */
interface ToldTo {
  text: string;
  tokens: readonly Token[];
  isAsk: boolean;
  isSent: boolean;
}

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
  if (words.slice(-1).some((word) => SMALL.has(word))) return [words.join(' ')];
  const kept = words.filter((word) => !SMALL.has(word));
  const own = kept.filter((word, at) => !NOUNS.has(word) || (at > 0 && at < kept.length - 1));
  return [words, own].filter((name) => name.length > 0).map((name) => name.join(' '));
}

/** How many words of the rest only say that a message comes. "Un messaggio di benvenuto" is what was said. */
function announced(rest: readonly Token[], isSent: boolean): number {
  const words = wordsOf(rest);
  const after = past(words, A_MESSAGE);
  const saying = past(after ?? (isSent ? words : []), SAYING);
  if (saying) return words.length - saying.length;
  if (!after) return 0;
  const count = words.length - after.length;
  // "Manda a Menu il messaggio ciao", and not "il messaggio di benvenuto".
  const isTheMessage = isSent && past(words, THE_MESSAGE) !== null && !past(after, LINKS);
  return isTheMessage || rest.slice(count, count + 1).every(({ gap }) => STOP.test(gap)) ? count : 0;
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

/** Null for a sentence that tells nobody anything. */
function toldIn(sentence: string): ToldTo | null {
  const text = (afterName(sentence) ?? sentence).normalize('NFKC').trim();
  const all = tokensOf(text);
  const words = without(wordsOf(all), LEAD);
  const isAsk = past(words, ASK) !== null;
  const after = past(words, isAsk ? ASK : TELL);
  if (!after?.length) return null;
  // "Can you tell Menu to stop?": the question is for Axiboard.
  const isForAxiboard = !isAsk && past(wordsOf(all), CAN_YOU);
  return { text: isForAxiboard ? text.replace(/\?$/u, '') : text, tokens: all.slice(all.length - after.length), isAsk, isSent: past(words, SEND) !== null };
}

/** The sentence cut after so many words of the name. */
function cutAfter({ text, tokens, isAsk, isSent }: ToldTo, count: number): Cut {
  const rest = tokens.slice(count);
  const link = linkIn(rest, isAsk);
  const skipped = isAsk ? 0 : announced(rest, isSent);
  const last = tokens.at(count - 1 + (link ? rest.length - link.length : skipped));
  const said = last && last !== tokens.at(-1) ? text.slice(last.end).replace(BETWEEN, '').trim() : '';
  return { names: namesIn(wordsOf(tokens.slice(0, count))), text: said && isAsk ? asked(said, rest, link) : said, ends: endsAt(rest, isAsk) };
}

/** The cut read as the name of a session; null when nothing is called so, or when part of a name is all there is and nothing says that it ends there. */
function readingOf(cut: Cut, sessions: readonly Thing[]): Reading | null {
  const like = (wanted: Likeness): Reading | null => {
    for (const session of cut.names) {
      const called = sessions.filter(({ name }) => likeness(session, name) === wanted);
      const first = called.at(0);
      if (first) return { ...cut, session, isWhole: wanted === 'same', called, first };
    }
    return null;
  };
  return like('same') ?? (cut.ends && cut.text ? like('part') : null);
}

/** Those that may be meant, the whole names first. */
function meant(readings: readonly Reading[]): Reading[] {
  const [whole, part] = [readings.filter(({ isWhole }) => isWhole), readings.filter(({ isWhole }) => !isWhole)];
  // Where a whole name ends for sure, what comes after is the message: only another whole name may go on.
  const sure = whole.findLastIndex(({ ends }) => ends === 'sure');
  if (sure >= 0) {
    const all = whole.slice(0, sure + 1);
    return all.filter((one, at) => !all.slice(at + 1).some(({ called }) => called.every((session) => one.called.includes(session))));
  }
  const longest = whole.at(0);
  const other = part.findLast(({ ends }) => ends === 'sure') ?? part.at(0);
  if (!longest || !other) return [longest ?? other].filter((one) => one !== undefined);
  const isShorter = readings.indexOf(other) > readings.indexOf(longest);
  const isNoOther = isShorter && (other.ends !== 'sure' || other.called.every((session) => longest.called.includes(session)));
  return isNoOther ? [longest] : [longest, other];
}

/** The name of the session in front, and what is told to it; null when it is told to another. */
function toFront(told: ToldTo): Told | null {
  const rest = past(wordsOf(told.tokens), IN_FRONT);
  if (!rest) return null;
  const { text } = cutAfter(told, told.tokens.length - rest.length);
  return text ? { is: 'message', message: { session: THE_ONE_IN_FRONT, text } } : { is: 'no-text', name: THE_ONE_IN_FRONT };
}

/** What the readings that may be meant come to, each session with its id: another may be called so by the time the user has chosen. */
function toldBy(readings: readonly Reading[]): Told | null {
  const only = readings.length === 1 ? readings.at(0) : undefined;
  // Which of those with part of a name is asked as for any command (tools/named.ts).
  if (only) return { is: 'message', message: { session: only.session, text: only.text, ...(only.called.length === 1 && { id: only.first.id }) } };
  const choices = readings.flatMap(({ called, session, text }) => called.map(({ id, name, where }) => ({ name, where: `${where}: “${text}”`, message: { session, id, text } })));
  return choices.length > 0 ? { is: 'several', choices } : null;
}

/** What is told to a session, or asked of it; null when the sentence tells nobody anything, or no session is called so. */
export async function messageToSession(sentence: string, finder: Pick<Finder, 'find'>): Promise<Told | null> {
  const told = toldIn(sentence);
  if (!told || wasCut(told.text) || past(wordsOf(told.tokens), ANYONE)) return null;
  const inFront = toFront(told);
  if (inFront) return inFront;
  const cuts = told.tokens
    .slice(0, MAX_NAME_WORDS)
    .map((_, at) => cutAfter(told, at + 1))
    .reverse();
  const { same, part } = await finder.find({ names: cuts.flatMap(({ names }) => names), kinds: ['session'], projectId: null });
  const readings = cuts.map((cut) => readingOf(cut, [...same, ...part])).filter((reading) => reading !== null);
  const silent = readings.find(({ text }) => !text);
  return silent ? { is: 'no-text', name: silent.first.name } : toldBy(meant(readings));
}
