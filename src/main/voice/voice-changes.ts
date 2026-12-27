// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the voice did, in the log of the changes of sessions (manage/change-log.ts):
// written, listed and undone. The types let in no text that was said, written
// or seen: of the screen there is the kind of thing done, the app, the step of
// the approved plan and how it ended.

import type { SessionChangeRow, UndoAnswer } from '../../common/ipc/session-changes-api';
import type { ChangeLog } from '../manage/change-log';
import type { ScreenAction } from '../manage/change-view';
import { visible } from '../manage/confirm-text';
import type { Confirmations } from '../manage/confirmations';
import type { ApprovedStep } from '../manage/plan-proposals';
import { refuse } from '../session-control-messages';
import { OthersText } from './answers';
import { VOICE_ID, VOICE_NAME } from './voice-id';

/** A thing done longer ago than this is asked about before it is undone: the user may have another one in mind. */
const LATELY_MS = 10 * 60_000;
const ANSWER_MS = 60_000;
const NO_YES = { no: 'You said no.', timeout: 'There was no answer in time.' } as const;

/** "3 hours ago". */
function agoText(ms: number): string {
  const ago = new Intl.RelativeTimeFormat('en');
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return ago.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 48 ? ago.format(-hours, 'hour') : ago.format(-Math.round(hours / 24), 'day');
}

export interface VoiceChangesDeps {
  /** Whether the user lets it be done with no question. */
  mayUndo: () => boolean;
  log: () => ChangeLog;
  confirmations: () => Pick<Confirmations, 'request'>;
  /** The log in words, and the user's own undo (manage/change-view.ts). */
  view: { list(sessionId: string): SessionChangeRow[]; undo(sessionId: string, id: number): Promise<UndoAnswer> };
}

export interface OnScreen {
  action: ScreenAction;
  app: string;
  outcome: 'done' | 'failed' | 'stopped';
}

/** 'cannot-undo': the last thing is one that nothing takes back; the one before it is left alone. */
export type Undone = { did: 'nothing-to-undo' } | { did: 'undone' | 'cannot-undo'; what: InWords } | { did: 'not-undone'; what: InWords; why: InWords };
/** For the user, who sees it: it has the titles of sessions and the names of projects in it. */
type InWords = OthersText<string>;

export class VoiceChanges {
  readonly #deps: VoiceChangesDeps;
  #undoing: Promise<unknown> = Promise.resolve();

  constructor(deps: VoiceChangesDeps) {
    this.#deps = deps;
  }

  /** The newest first, as a window shows them. */
  list(): SessionChangeRow[] {
    return this.#deps.view.list(VOICE_ID);
  }

  sessionStarted(sessionId: string, projectId: string): void {
    this.#deps.log().record({
      sessionId: VOICE_ID,
      projectId: null,
      tool: 'start_session',
      op: 'start_session',
      targetType: 'session',
      targetId: sessionId,
      targetProjectId: projectId,
      before: {},
      after: {},
      confirmed: true,
    });
  }

  /** One thing done on the screen in a step of an approved plan, in an app that step names; a look, also in a step the user does. */
  onScreen({ step, place }: Pick<ApprovedStep, 'step' | 'place'>, { action, app, outcome }: OnScreen): void {
    if (!step.apps.includes(app)) refuse('The step does not name this app.');
    this.#deps.log().record({
      sessionId: VOICE_ID,
      projectId: null,
      tool: 'screen',
      op: action,
      targetType: 'screen',
      targetId: app,
      targetProjectId: null,
      before: {},
      after: { step: place, outcome },
      confirmed: true,
    });
  }

  /** "Undo the last thing": the last one the voice did that is not undone yet, and no other, also when the user had said yes to it. Said twice, the second is for the one before it. */
  undoLast(): Promise<Undone> {
    const undone = this.#undoing.then(() => this.#undoLast());
    this.#undoing = undone.catch(() => null);
    return undone;
  }

  async #undoLast(): Promise<Undone> {
    const last = this.list().find(({ undoneAt }) => undoneAt === null);
    if (!last) return { did: 'nothing-to-undo' };
    const what = new OthersText(last.what);
    if (!last.canUndo) return { did: 'cannot-undo', what };
    const why = await this.#whyNot(last);
    if (why !== null) return { did: 'not-undone', what, why: new OthersText(why) };
    const answer = await this.#deps.view.undo(VOICE_ID, last.id);
    return answer.ok ? { did: 'undone', what } : { did: 'not-undone', what, why: new OthersText(answer.error) };
  }

  /** Why something of a while ago is not to be undone; null when it is, or was done just now. */
  async #whyNot({ at, what }: SessionChangeRow): Promise<string | null> {
    const ago = Date.now() - at;
    if (ago <= LATELY_MS || this.#deps.mayUndo()) return null;
    const details = [
      { label: 'What', value: visible(what) },
      { label: 'When', value: agoText(ago) },
    ];
    const asked = this.#deps.confirmations().request(
      {
        sessionId: VOICE_ID,
        from: VOICE_NAME,
        client: VOICE_NAME,
        tool: 'undo_change',
        title: 'Undo something of a while ago',
        details,
        answers: 'voice-or-click',
      },
      { timeoutMs: ANSWER_MS },
    );
    if (!asked) return 'Another question of the voice waits for you: answer that one first.';
    const answer = await asked.answer;
    if (answer === 'yes') return null;
    return answer === 'no' || answer === 'timeout' ? NO_YES[answer] : 'The question was taken away.';
  }
}
