// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a step of a plan may do that does not simply come back: something is
// deleted, moved, overwritten or published. Whoever wrote the plan says so of
// each step, and is not believed alone: the words of the step and of what it
// asks a session to do are looked through too, in Italian and in English. A step
// nobody said anything of is marked as well. A plan with such a step takes a
// click (plan-proposals.ts).

import { keysOf } from '../../common/unknown-values';
import { plain } from '../voice/words';

export const KINDS = ['reads', 'adds', 'deletes', 'moves', 'overwrites', 'publishes'] as const;
export type Kind = typeof KINDS[number];
export type StepRisk = Exclude<Kind, 'reads' | 'adds'> | 'unsure';

/** How the words for it begin, and those that are whole; a word too many only asks for a click. */
const WORDS: Readonly<Record<Exclude<StepRisk, 'unsure'>, { begins: string; whole: string }>> = {
  deletes: {
    begins: 'cancell elimin rimuov rimoz svuot togli puli ripuli disinstall delet remov eras purg trash discard clean truncat uninstall prun rmdir',
    whole: 'butta buttare butto wipe wiping drop drops dropped dropping rm',
  },
  moves: { begins: 'spost rinomin trasfer archiv migra renam transfer', whole: 'move moves moved moving mv' },
  overwrites: {
    begins: 'sovrascriv sostitu rimpiazz ripristin azzer riscriv formatt overwrit replac restor revert reset rebas rewrit',
    whole: 'force forces forced forcing format formats',
  },
  publishes: {
    begins: 'pubblica pubblich sped rilasci distribu condivid annunci acquist push deploy publish releas send upload merg submit email pay purchas',
    whole: 'invia inviare inviamo invio inviando manda mandare mandiamo mando mail caricare paga pagare pagamento pagamenti compra comprare post posta posts posted posting share shares sharing buy',
  },
};
const listOf = (words: string): string[] => words.split(' ');

const isSaidIn = (words: readonly string[], { begins, whole }: { begins: string; whole: string }): boolean =>
  words.some(word => listOf(whole).includes(word) || listOf(begins).some(start => word.startsWith(start)));

/** What to mark a step with: what was said of it, and what its words say. */
export function risksOf(said: readonly Kind[], texts: readonly string[]): StepRisk[] {
  const words = texts.flatMap(text => plain(text).split(' '));
  const found = keysOf(WORDS).filter(kind => said.includes(kind) || isSaidIn(words, WORDS[kind]));
  return found.length || said.length ? found : ['unsure'];
}
