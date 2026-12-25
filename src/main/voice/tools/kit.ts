// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a tool of the voice is made of: how the model sees it, and what it gets
// ready for one call. It does nothing by itself: it says which action of the
// table it is (levels.ts), what the user sees of it, and how to do it
// (voice-control.ts does it, at once or after their yes).

import type { VoiceCard } from '../../../common/ipc/voice-api';
import type { Asking } from '../../manage/open-requests';
import { Refusal } from '../../session-control-messages';
import type { Tool } from '../../tool-schema';
import type { VoiceAnswer } from '../answers';
import type { Ref, VoiceConversation } from '../conversation';
import type { Thing } from '../find';
import type { AskedAction, FreeChange, FreeLook, VoiceActionName } from '../levels';

/** What is done, in the app's words, and the name of what it is done on, which others may have written. For the user alone. */
export interface Shown { action: string; name?: string }

export interface Acted {
  /** For the model. */
  answer: VoiceAnswer;
  /** For the user: how it ended, in the app's words. Without it, the model says it. */
  outcome?: string;
  card?: VoiceCard;
  /** What was found by its name, that the user can go to. */
  things?: readonly Thing[];
}

type Question = Pick<Asking, 'title' | 'details' | 'projectId'>;

/** Waits for something outside the app, once the yes has come: the user sees what for, and a stop ends the act there. */
export type Look = (at: string, look: () => Promise<void>) => Promise<void>;

/** An action, ready to be done: one that may need a yes always comes with the question. `isAskedFor`: by the user themselves (conversation.ts). */
export type Prepared = { shown: Shown; act: (look: Look) => Promise<Acted> } & (
  | { action: FreeLook }
  | { action: FreeChange; isAskedFor: boolean; asking: Question }
  | { action: AskedAction; asking: Question }
);

/** Takes the arguments that were checked against the tool's schema. */
type Prepare = { prepare(args: object, conversation: VoiceConversation): Prepared | Promise<Prepared> }['prepare'];
export interface VoiceTool {
  tool: Tool;
  prepare: Prepare;
  /** What the model is told of arguments that do not fit, where the sentence made from the schema would be of another tool. */
  whenWrong?: string;
}

/** One of several things with the name that was said. */
export interface Candidate { name: string; where: string; at?: number; ref: Ref }

/** More than one thing is called so: the user says which, and the call is made again with it. */
export class Several extends Refusal {
  readonly candidates: readonly Candidate[];
  /** The arguments of the call, with the one that was chosen. */
  readonly withChosen: (ref: Ref) => object;

  constructor(candidates: readonly Candidate[], withChosen: (ref: Ref) => object) {
    super('More than one thing may be meant: the user is choosing on the screen. Say nothing more.');
    this.candidates = candidates;
    this.withChosen = withChosen;
  }
}

/** `at`: in the app's words. */
export interface Looking { at: string; stop: AbortController }

/** What whoever shows a call to the user is told, as it goes on. One that fails says why in its answer. */
export type Step =
  | { is: 'begun'; action: VoiceActionName; shown: Shown }
  | { is: 'asked'; requestId: string }
  | ({ is: 'looks' } & Looking)
  | { is: 'looked' }
  | { is: 'done'; acted: Acted }
  | { is: 'several'; candidates: readonly Candidate[]; withChosen: (ref: Ref) => object };
export type OnStep = (step: Step) => void;
