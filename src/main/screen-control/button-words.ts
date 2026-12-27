// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the name of a button, or of a line of a menu, says that it leads to: the
// words that are read in a sentence (manage/risk-words.ts), and those that say
// it only on a button, in Italian and in English. One too many costs the user a
// click, and one that is missing costs what is gone: in doubt a word is here.
// The names of the usual folders and tabs lead to nothing but themselves.

import { LASTING } from '../manage/step-risk';
import { saysThat, type Lasting } from '../manage/risk-words';
import { plain } from '../voice/words';

/** Words and phrases, as `plain` writes them; one that ends in * is the beginning of a word. */
const ON_A_BUTTON: Readonly<Record<Lasting, readonly string[]>> = {
  deletes: ['clear', 'empty', 'unsubscribe', 'unfollow', 'unfriend', 'leave', 'block', 'reject', 'decline', 'don t save', 'dont save', 'do not save', 'non salvare', 'disiscriv*', 'annulla iscrizione', 'annulla l iscrizione', 'disdi*', 'abbandona', 'esci dal gruppo', 'blocca', 'rifiuta', 'smetti di seguire'],
  moves: ['archive', 'snooze', 'posticipa'],
  overwrites: ['resett*', 'undo all', 'annulla tutto', 'replace all', 'merge', 'unisci'],
  publishes: [
    'reply',
    'respond',
    'post',
    'comment',
    'accept',
    'confirm',
    'approve',
    'agree',
    'sign',
    'subscribe',
    'checkout',
    'check out',
    'call',
    'join',
    'like',
    'follow',
    'rsvp',
    'vote',
    'install',
    'rispondi',
    'commenta',
    'accett*',
    'conferm*',
    'approva',
    'firma',
    'iscriviti',
    'abbonati',
    'chiama',
    'partecipa',
    'unisciti',
    'mi piace',
    'segui',
    'vota',
    'installa',
  ],
};

const PLACES = new Set([
  'inbox',
  'sent',
  'sent mail',
  'sent items',
  'sent messages',
  'draft',
  'drafts',
  'outbox',
  'spam',
  'junk',
  'deleted items',
  'deleted messages',
  'recently deleted',
  'archived',
  'posts',
  'comments',
  'format menu',
  'posta in arrivo',
  'posta in uscita',
  'posta inviata',
  'posta eliminata',
  'posta indesiderata',
  'inviata',
  'inviati',
  'messaggi inviati',
  'bozza',
  'bozze',
  'eliminati',
  'eliminati di recente',
  'archivio',
  'archiviati',
  'commenti',
  'menu format',
  'menu formato',
]);
/** What kind of thing it is, and how many are in it. */
const AROUND_A_PLACE = new Set(['the', 'la', 'il', 'folder', 'tab', 'mailbox', 'cartella', 'scheda', 'casella']);
const isPlace = (words: readonly string[]): boolean => PLACES.has(words.filter((word) => !AROUND_A_PLACE.has(word) && !/^\d+$/.test(word)).join(' '));

/** Whether one of the phrases is in the words, each of them whole. */
const isIn = (words: readonly string[], phrases: readonly string[]): boolean => {
  const all = ` ${words.join(' ')} `;
  return phrases.some((phrase) => all.includes(phrase.endsWith('*') ? ` ${phrase.slice(0, -1)}` : ` ${phrase} `));
};

/** What something with this name may lead to; nothing for most. */
export function leadsTo(name: string): Lasting[] {
  const said = plain(name);
  const words = said.split(' ');
  return isPlace(words) ? [] : LASTING.filter((kind) => saysThat(kind, said) || isIn(words, ON_A_BUTTON[kind]));
}
