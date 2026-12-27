// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whom a sentence speaks to, without a model: what the user has told to someone
// else ("tell Menu…"), and what someone said ("Menu told me…"), is no wish of
// theirs for the voice, whatever its words ask for. "The client asked for two
// prices: help me think" is one: a report ends with its sentence, an order does not.

import { AROUND, BEFORE, past, phrases, plain, skip, without, type Words } from './words';

const setOf = (...words: readonly string[]): ReadonlySet<string> => new Set(words.join(' ').split(' '));

/** "Di'" and "dì" lose their sign as words, and are then the "di" of any sentence: this is said for them. */
const SAY = /(?<!\p{L})d(?:i['’]|ì)(?!\p{L})/giu;
const TELL_THEM = 'digli diglielo dille dillo ditegli ditele ditelo chiedigli chiediglielo chiedile rispondigli rispondile scrivigli scrivile mandagli mandale';
const REPORTS = ['dico dici dice diciamo dite dicono dicevo dicevi diceva dicevano disse dissi dissero detto detta detti dette chiede chiedono chiese chiesto chiesta chiesti chieste scritto risposto', 'told tells asked asks said says saying wrote written replied'].join(' ');
/** Said to who listens. */
export const TO_ME = phrases('dimmi', 'dimmelo', 'dicci', 'dirmi', 'dirci', 'chiedimi', 'chiedici', 'tell me', 'tell us', 'ask me', 'ask us');

const ORDERED = setOf(TELL_THEM);
const REPORTED = setOf(REPORTS);
const SAYING = setOf(TELL_THEM, 'dire dica dicano dicendo diro dirai dira diremo diranno direi direbbe dirgli dirglielo dirle dirlo dirti dirvi tell telling ask asking say', REPORTS);
const ASKING = /^chied/u;
/** These are of any task ("devo scrivere i test"): they say something only with whom, or what, after them; and the others only with whom. */
const WRITING = /^(?:scriv|scritto|rispond|risposto|mand|invi|comunic|writ|wrote|repl[yi]|send|sent$)/u;
const WITH_WHOM = setOf('di sapere messaggio message');
const TO_WHOM = setOf('a ad al allo alla all ai agli alle to');
const WHAT = setOf('che that');
const THEM = setOf('me us him her them');

/** Before an order; "don't tell Menu" is one too. */
const LEADS = phrases(...AROUND, ...BEFORE, 'no', 'anzi', 'e', 'poi', 'ma', 'quindi', 'adesso', 'ora', 'non', 'puoi', 'potresti', 'and', 'then', 'but', 'so', 'actually', 'now', "don't", 'do not', 'can you', 'could you');
const TELL = phrases('tell', 'ask');
const NOBODY = phrases('me', 'us', 'for', 'about', 'if', 'whether');
const WRITE = phrases('di', 'dire', 'dite', 'chiedi', 'chiedete', 'scrivi', 'rispondi', 'manda', 'invia', 'comunica', 'fai sapere', 'say', 'write', 'reply', 'send');
const MESSAGE = phrases('anche', 'also', 'un messaggio', 'il messaggio', 'a message', 'the message');

/** A comma, or the end of a sentence, stays with what is before it. "10:30" and "v1.2" have none. */
const PARTS = /(?<=[,.:;!?…])(?=\s)/u;
/** How much of what follows "told" or "ha chiesto" is only whom: "a Login page", "Login page", "me". */
const NAME = 2;

const startsWith = (words: Words, these: ReadonlySet<string>): boolean => words.slice(0, 1).some((word) => these.has(word));

function isSaying(words: Words): boolean {
  return words.some((word, at) => {
    const after = words.slice(at + 1);
    if (past(words.slice(at), TO_ME)) return false;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the beginning of a word, with nothing repeated
    if (SAYING.has(word) || ASKING.test(word)) return true;
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- the beginning of a word, with nothing repeated
    return startsWith(after, TO_WHOM) ? WITH_WHOM.has(word) || WRITING.test(word) : WRITING.test(word) && startsWith(after, WHAT);
  });
}

const isReport = (part: string): boolean =>
  plain(part)
    .split(' ')
    .some((word) => REPORTED.has(word));

/** An order that says with whom: "digli", "scrivi a Menu", "tell Menu". */
function isOrder(part: string): boolean {
  const all = plain(part).split(' ');
  if (all.some((word) => ORDERED.has(word))) return true;
  const words = without(all, LEADS);
  const told = past(words, TELL);
  if (told) return told.length > 0 && !past(told, NOBODY);
  return startsWith(skip(past(words, WRITE) ?? [], MESSAGE), TO_WHOM);
}

/** "Menu told me:", and what follows is what was told. After "The client asked for two prices:" it is the user who goes on. */
function isAnnouncing(part: string): boolean {
  const words = plain(part).split(' ');
  const at = words.findLastIndex((word) => REPORTED.has(word));
  if (at < 0 || !part.trimEnd().endsWith(':')) return false;
  const whom = words.slice(at + 1);
  if (startsWith(whom, THEM)) return whom.length === 1;
  if (startsWith(whom, TO_WHOM)) return whom.length <= 1 + NAME;
  return whom.length <= (words[at] === 'told' ? NAME : 0);
}

/** Whether the first of these wishes in what was said is one the user told to someone else, or heard from them. */
export function isForOthers(said: string, wishes: readonly Words[]): boolean {
  const parts = said.replace(SAY, ' digli ').split(PARTS);
  for (const [index, part] of parts.entries()) {
    const words = plain(part).split(' ');
    const at = words.findIndex((_, from) => past(words.slice(from), wishes) !== null);
    if (at < 0) continue;
    const before = parts.slice(0, index);
    const sentence = before.findLastIndex((earlier) => !earlier.trimEnd().endsWith(',')) + 1;
    return isSaying(words.slice(0, at)) || before.some(isOrder) || before.slice(sentence).some(isReport) || before.slice(0, sentence).slice(-1).some(isAnnouncing);
  }
  return false;
}
