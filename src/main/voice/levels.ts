// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user must say or press before the voice does each thing it can do:
// nothing, a yes that may be spoken, or a click. This is the only place that
// says it, and it is the main process's: the model neither sees a level nor
// gives one. An action that is not in the table has no name to be done by, and
// one that needs a yes cannot be done without a question (voice-control.ts), so
// a new one that says neither does not compile.

import type { Answers } from '../../common/ipc/confirmations-api';
import type { OpenedBy } from '../listening/listener';
import type { Control } from './vocabulary';

export type Level = 'none' | Answers;

/** How a command came: said here with the microphone opened by hand or by the app's name, or sent from a paired device, where it was typed or dictated. */
export type SaidBy = OpenedBy | 'device';

/** Whether the user meant it for sure: they opened the microphone with their hand, or sent it from a device. Anything else may be a sound of the computer. */
export const isMeant = (by: SaidBy): boolean => by === 'hand' || by === 'device';

/** All the voice can do. */
export type VoiceActionName = 'find' | 'read' | 'show_card' | 'open' | 'start_empty_session' | 'watch' | 'add_note' | 'put_draft' | 'start_empty_session_in_worktree' | 'start_more_empty_sessions' | 'update_plan' | 'start_session' | 'send_to_session' | 'approve_plan' | 'give_screen_control' | 'stop_session';

const LEVELS = {
  // Nothing is changed, or nothing that runs: the user sees it and goes on from there.
  find: 'none',
  read: 'none',
  show_card: 'none',
  open: 'none',
  start_empty_session: 'none',
  watch: 'none',
  add_note: 'none',
  put_draft: 'none',
  // Someone goes to work, or what is written, or the repository, is not as it was.
  start_empty_session_in_worktree: 'voice-or-click',
  // One is a look; a model that opens them one after the other is not doing what it was told.
  start_more_empty_sessions: 'voice-or-click',
  update_plan: 'voice-or-click',
  start_session: 'voice-or-click',
  send_to_session: 'voice-or-click',
  approve_plan: 'voice-or-click',
  give_screen_control: 'voice-or-click',
  // What is lost does not come back.
  stop_session: 'click',
} as const satisfies Readonly<Record<VoiceActionName, Level>>;

/** What is done at once, and what only after a yes. */
export type FreeAction = { [Name in VoiceActionName]: (typeof LEVELS)[Name] extends 'none' ? Name : never }[VoiceActionName];
export type AskedAction = Exclude<VoiceActionName, FreeAction>;

/** A look: it leaves everything as it was, whoever wanted it. */
type Look = 'find' | 'read' | 'show_card';
/** Free, and yet something is not as it was: what the user did not say themselves is asked, as below (conversation.ts). */
export type FreeChange = Exclude<FreeAction, Look>;
export type FreeLook = Extract<FreeAction, Look>;

/** How the yes to an action may be given. A text others wrote only raises it: the model may be saying what that text told it to. */
export function answersFor(action: AskedAction | FreeChange, hasOthersText: boolean): Answers {
  const level = LEVELS[action];
  if (hasOthersText) return 'click';
  return level === 'none' ? 'voice-or-click' : level;
}

/**
 * What can be decided with the app's name alone, while always listening is on:
 * a video or a page that is read aloud can say it too, with nobody there. So it
 * refuses and stops, and says yes to nothing: what starts, goes on, is taken
 * back or looks at the screen is said with the microphone opened by hand.
 */
export const BY_NAME = {
  no: true,
  stop: true,
  cancel: true,
  pause: true,
  explain: true,
  'explain-step': true,
  // But where nothing of the app's begins after it (plan-work.ts).
  'step-done': false,
  // A plan on the board is as the user left it.
  'remove-step': false,
  yes: false,
  'do-it': false,
  guide: false,
  resume: false,
  again: false,
  undo: false,
  'show-where': false,
  // But for a list that only leads to what there is (offered-list.ts).
  pick: false,
} as const satisfies Readonly<Record<Control['kind'], boolean>>;

/**
 * What can be decided with words that come from a paired device. Whoever wrote
 * them means them, but a device says yes with a press alone, on what it shows:
 * the questions have buttons there, and words may come late.
 */
const BY_DEVICE = { ...BY_NAME, again: true, undo: true } as const satisfies Readonly<Record<Control['kind'], boolean>>;

const DECIDES = { name: BY_NAME, device: BY_DEVICE } as const;

export const mayDecide = (kind: Control['kind'], by: SaidBy): boolean => by === 'hand' || DECIDES[by][kind];

/**
 * What is free when the user asks for it (above), by the app's name alone. What
 * writes something asks, as the words may be a video's; an empty session is the
 * first thing one asks for, and opens, but not one after the other (at-once.ts).
 */
export const FREE_BY_NAME = {
  open: 'free',
  watch: 'free',
  start_empty_session: 'now-and-then',
  add_note: 'asks',
  put_draft: 'asks',
} as const satisfies Readonly<Record<FreeChange, 'free' | 'now-and-then' | 'asks'>>;
