// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice did, in the log of the changes of sessions (manage/change-log.ts):
// written, listed and undone. The types let in no text that was said, written
// or seen: of the screen there is the kind of thing done, the app, the step of
// the approved plan and how it ended.

import type { SessionChangeRow, UndoAnswer } from '../../common/ipc/session-changes-api';
import type { ChangeLog } from '../manage/change-log';
import type { ScreenAction } from '../manage/change-view';
import type { ApprovedStep } from '../manage/plan-proposals';
import { refuse } from '../session-control-messages';
import { VOICE_ID } from './voice-id';

export interface VoiceChangesDeps {
  log: () => ChangeLog;
  /** The log in words, and the user's own undo (manage/change-view.ts). */
  view: { list(sessionId: string): SessionChangeRow[]; undo(sessionId: string, id: number): Promise<UndoAnswer> };
}

export interface OnScreen { action: ScreenAction; app: string; outcome: 'done' | 'failed' | 'stopped' }

/** 'cannot-undo': the last thing is one that nothing takes back; the one before it is left alone. */
export type Undone = { did: 'nothing-to-undo' } | { did: 'undone' | 'cannot-undo'; what: string } | { did: 'not-undone'; what: string; why: string };

export class VoiceChanges {
  readonly #deps: VoiceChangesDeps;

  constructor(deps: VoiceChangesDeps) {
    this.#deps = deps;
  }

  /** The newest first, as a window shows them. */
  list(): SessionChangeRow[] {
    return this.#deps.view.list(VOICE_ID);
  }

  sessionStarted(sessionId: string, projectId: string): void {
    this.#deps.log().record({
      sessionId: VOICE_ID, projectId: null, tool: 'start_session', op: 'start_session',
      targetType: 'session', targetId: sessionId, targetProjectId: projectId, before: {}, after: {}, confirmed: true,
    });
  }

  /** One thing done on the screen in a step of an approved plan, in an app that step names. */
  onScreen({ step, place }: ApprovedStep, { action, app, outcome }: OnScreen): void {
    if (!step.apps.includes(app)) refuse('The step does not name this app.');
    this.#deps.log().record({
      sessionId: VOICE_ID, projectId: null, tool: 'screen', op: action,
      targetType: 'screen', targetId: app, targetProjectId: null, before: {}, after: { step: place, outcome }, confirmed: true,
    });
  }

  /** "Undo the last thing": the last one the voice did that is not undone yet, and no other. */
  async undoLast(): Promise<Undone> {
    const last = this.list().find(({ undoneAt }) => undoneAt === null);
    if (!last) return { did: 'nothing-to-undo' };
    const { id, what, canUndo } = last;
    if (!canUndo) return { did: 'cannot-undo', what };
    const answer = await this.#deps.view.undo(VOICE_ID, id);
    return answer.ok ? { did: 'undone', what } : { did: 'not-undone', what, why: answer.error };
  }
}
