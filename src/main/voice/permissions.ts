// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user lets the voice do with no question (Settings › Voice › Without
// asking). All of it is off until they turn it on, and it is read anew each
// time. It takes the place of a yes and of nothing else: what is never done, the
// checks before an act, and Pause and Stop are as they were.

import type { VoicePermissions } from '../../common/voice-choices';
import type { PlanContent, PlanStep } from '../manage/plan-content';
import { isMeant, type AskedAction, type FreeChange, type SaidBy } from './levels';

type Kind = Exclude<keyof VoicePermissions, 'unsure'>;

const KINDS = {
  open: 'write',
  watch: 'write',
  add_note: 'write',
  put_draft: 'write',
  update_plan: 'write',
  send_to_session: 'write',
  undo_change: 'write',
  start_empty_session: 'start',
  start_empty_session_in_worktree: 'start',
  start_more_empty_sessions: 'start',
  start_session: 'start',
  stop_session: 'stop',
  approve_plan: 'plans',
  give_screen_control: 'screen',
} as const satisfies Readonly<Record<AskedAction | FreeChange | 'undo_change', Kind>>;

/** How it was asked for. With the app's name alone it may be a video's, and after a text of others it may be that text's. */
export interface Heard {
  by: SaidBy;
  hasOthersText: boolean;
}

const needsOf = ({ apps, sessions, marks }: PlanStep): Kind[] => [...(apps.length ? ['screen' as const] : []), ...(sessions.length ? ['start' as const] : []), ...(marks.length ? ['lasting' as const] : [])];

export class Permissions {
  readonly #saved: () => VoicePermissions;

  constructor(saved: () => VoicePermissions) {
    this.#saved = saved;
  }

  may(action: keyof typeof KINDS, heard: Heard): boolean {
    return this.#has([KINDS[action]], heard);
  }

  /** Whether a plan begins as soon as it is there: only with all that its steps do, and when it asks the user nothing. */
  mayCarryOut({ steps, questions }: Pick<PlanContent, 'steps' | 'questions'>, heard: Heard): boolean {
    return questions.length === 0 && this.#has([KINDS.approve_plan, ...steps.flatMap(needsOf)], heard);
  }

  /** Whether a step of an approved plan takes the mouse and the keyboard. */
  mayUseScreen({ marks }: Pick<PlanStep, 'marks'>, hasOthersText: boolean): boolean {
    return this.#has([KINDS.give_screen_control, ...(marks.length ? ['lasting' as const] : [])], { by: 'hand', hasOthersText });
  }

  /** Whether it does there also what it would wait for a click for. */
  mayPressAll(hasOthersText: boolean): boolean {
    return this.#has([KINDS.give_screen_control, 'lasting'], { by: 'hand', hasOthersText });
  }

  #has(kinds: readonly Kind[], { by, hasOthersText }: Heard): boolean {
    const allowed = this.#saved();
    // Who sent it from a device is known by what any program could write: for the screen they are asked, here or with a yes they sign.
    if (by === 'device' && kinds.includes('screen')) return false;
    return kinds.every((kind) => allowed[kind]) && (allowed.unsure || (isMeant(by) && !hasOthersText));
  }
}
