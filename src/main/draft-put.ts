// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What came of a draft that was to go in the terminal of a session (app/draft-into.ts), and how a refusal is said.

/** 'added': after text that was there already. 'typing': the terminal never stopped being written to. */
export type DraftPut = 'put' | 'added' | 'not-ready' | 'typing';

/** Puts a text in the prompt of a session, as a paste with no Enter. */
export type DraftInto = (sessionId: string, text: string) => Promise<DraftPut>;

const REFUSALS = new Map<DraftPut, string>([
  ['not-ready', 'This session is working, waits for your answer or is not running. Try again when it is idle.'],
  ['typing', 'Something is being typed in this session right now. Try again in a moment.'],
]);

/** Throws what the user must read when the draft was refused; `words` say it in another way. */
export function mustBePut(done: DraftPut, words: Partial<Record<DraftPut, string>> = {}): 'put' | 'added' {
  if (done === 'put' || done === 'added') return done;
  throw new Error(words[done] ?? REFUSALS.get(done));
}
