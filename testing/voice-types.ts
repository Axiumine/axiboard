// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What must not compile in the voice: each line below that should be refused is
// marked, and the typecheck fails when the compiler takes one.
import { OthersText, OwnWords } from '../src/main/voice/answers';
import type { AskedAction, FreeAction, Level, VoiceActionName } from '../src/main/voice/levels';
import type { ApprovedStep } from '../src/main/manage/plan-proposals';
import type { Undone } from '../src/main/voice/voice-changes';

const title: string = 'a title its agent wrote';
const undone: Undone = { did: 'undone', what: new OthersText(title) };

export const compiled = [
  OwnWords.of({ match: 'one', found: [{ ref: 's1', kind: 'session' }], count: 3 }),
  // @ts-expect-error -- a text that may be anyone's is no OwnWords
  OwnWords.of(title),
  // @ts-expect-error -- nor is it one deeper down
  OwnWords.of({ found: [{ ref: 's1', title }] }),
  // @ts-expect-error -- nor beside others that may be told
  OwnWords.of({ session: 's1', project: title.slice(1) }),
  // @ts-expect-error -- what was undone is said with a title in it
  OwnWords.of(undone),
];

// @ts-expect-error -- a new action has to say its level
export const withoutLevel: Record<VoiceActionName, Level> = { find: 'none' };
// @ts-expect-error -- what needs a yes is not done at once
export const atOnce: FreeAction = 'start_session';
// @ts-expect-error -- and an action that is not in the table is none
export const unknownAction: AskedAction = 'delete_project';
/** A step is approved by the user, not made: what only looks like one is none. */
type LooksApproved = { [Key in keyof ApprovedStep]: ApprovedStep[Key] };
export const madeUp: LooksApproved extends ApprovedStep ? 'taken' : 'refused' = 'refused';
