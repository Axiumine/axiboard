// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user wants told to a session, or asked of it, read without a model:
// "di' a Menu di fermarsi", "ask the login page session how long it takes".
// Where the name ends nobody says: each way to cut the sentence is tried on the
// names there are, the longest first, and with none of them it is no message.
// The message is the rest, as it was said. Nothing is sent here: the user is
// asked first, as with any message (tools/sessions.ts).

import { afterName } from '../speech/wake';
import type { Finder } from './find';
import { CUT } from './grammar';
import { likeness, type Likeness } from './names';
import { AROUND, BEFORE, past, phrases, plain, without, type Words } from './words';

export interface Message { session: string; text: string }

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
/** These are nobody's name. */
const ANYONE = phrases('me', 'mi', 'us', 'noi', 'him', 'her', 'them', 'it', 'lui', 'lei', 'loro', 'tutti', 'everyone', 'everybody', 'all');

/** Between the name and what is said: "di' a Menu | che | va bene". */
const LINKS = phrases('di', 'che', 'to', 'that');
const ORDERS = phrases('di', 'to');
/** Asked of someone, these are left out of the question: "ask Menu | whether | the tests pass". */
const WHETHER = phrases('se', 'if', 'whether');
/** What a question begins with, and stays in it. */
const QUESTIONS = phrases(
  'che', 'a che', 'in che', 'di che', 'cosa', 'quanto', 'quanta', 'quanti', 'quante', 'quale', 'quali', 'a quale', 'quando', 'perche', 'dove', 'come', 'chi',
  'what', 'when', 'where', 'why', 'which', 'who', 'how',
);
/** In a name they are said and not written: "la migrazione del database". */
const SMALL = new Set('il lo la l i gli le un una di del dello della dell dei degli delle the a an of for'.split(' '));
/** Said with a name, and none of it: "the login page session", "quella del menu". */
const NOUNS = new Set('sessione session quella quello one'.split(' '));
const MAX_NAME_WORDS = 8;

/** `gap`: what is between it and the word before. */
interface Token { word: string; from: number; gap: string }
/** One way to cut the sentence. `isMarked`: the words say that the name ends there. */
interface Cut { names: readonly string[]; text: string; isMarked: boolean }

/** The words as they are compared, each with its place in what was said. */
function tokensOf(text: string): Token[] {
  let end = 0;
  return [...text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)].map(({ 0: word, index }) => {
    const gap = text.slice(end, index);
    end = index + word.length;
    return { word: plain(word), from: index, gap };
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

/** Between the name and the message: how many words are of neither, and whether it is a question. */
function linkIn(words: Words, gap: string, isAsk: boolean): { skipped: number; isMarked: boolean; isQuestion: boolean } {
  const links = isAsk ? [...ORDERS, ...WHETHER] : LINKS;
  // After a colon every word is of the message.
  const link = gap.includes(':') ? null : past(words, links);
  return {
    skipped: link ? words.length - link.length : 0,
    isMarked: link !== null || /[:,;–—]/u.test(gap) || past(words, QUESTIONS) !== null,
    isQuestion: isAsk && (link === null || past(words, ORDERS) === null),
  };
}

/** What was said, as a sentence of its own. */
function written(said: string, isQuestion: boolean): string {
  const text = `${said.charAt(0).toUpperCase()}${said.slice(1)}`.trim();
  return isQuestion ? `${text.replace(/[.?]$/u, '')}?` : text;
}

/** Every way to cut a sentence that is for someone, the longest name first; none for any other sentence. */
function cutsOf(sentence: string): Cut[] {
  const text = (afterName(sentence) ?? sentence).normalize('NFKC').trim();
  if (CUT.test(text)) return [];
  const all = tokensOf(text);
  const words = without(wordsOf(all), LEAD);
  const isAsk = past(words, ASK) !== null;
  const after = past(words, isAsk ? ASK : TELL);
  if (!after || past(after, ANYONE)) return [];
  // "Can you tell Menu to stop?": the question is for Axiboard.
  const whole = !isAsk && past(wordsOf(all), CAN_YOU) ? text.replace(/\?$/u, '') : text;
  const tokens = all.slice(all.length - after.length);
  return tokens.slice(1, MAX_NAME_WORDS + 1).flatMap(({ gap }, index): Cut[] => {
    const [name, rest] = [tokens.slice(0, index + 1), tokens.slice(index + 1)];
    const { skipped, isMarked, isQuestion } = linkIn(wordsOf(rest), gap, isAsk);
    const first = rest.at(skipped);
    return first ? [{ names: namesIn(wordsOf(name)), text: written(whole.slice(first.from), isQuestion), isMarked }] : [];
  }).reverse();
}

/** The message in a sentence, and the session it is for, as it was called; null when it is none, or no session is called so. */
export async function messageIn(sentence: string, finder: Pick<Finder, 'find'>): Promise<Message | null> {
  const cuts = cutsOf(sentence);
  if (cuts.length === 0) return null;
  const { same, part } = await finder.find({ names: cuts.flatMap(({ names }) => names), kinds: ['session'], projectId: null });
  const called = [...same, ...part].map(({ name }) => name);
  for (const { names, text, isMarked } of cuts) {
    const like = (wanted: Likeness): string | undefined => names.find(name => called.some(one => likeness(name, one) === wanted));
    const session = like('same') ?? (isMarked ? like('part') : undefined);
    if (session) return { session, text };
  }
  return null;
}
