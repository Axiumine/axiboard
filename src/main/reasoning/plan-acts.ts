// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// All the user may do with the board, by a click: what they say goes through
// voice/spoken-control.ts to the same things. Each answers why it was not done,
// in words for the user, or nothing.

import type { VoicePlanAct } from '../../common/ipc/voice-plan-api';
import type { Exact, Mode, PlanProposals } from '../manage/plan-proposals';
import type { Began, Board } from './board';
import type { PlanWork } from './plan-work';

export interface PlanActsDeps {
  board: Pick<Board, 'think' | 'thinkWith' | 'again' | 'change' | 'explain' | 'cancel' | 'isRewriting'>;
  work: Pick<PlanWork, 'stepDone' | 'tryAgain'>;
  plans: Pick<PlanProposals, 'approve' | 'removeStep' | 'stop' | 'pause' | 'resume'>;
  /** Shows a session to the user; false when it could not. */
  openSession: (sessionId: string) => Promise<boolean>;
}

type Act = VoicePlanAct['act'];
type Doing = { [Name in Act]: (act: VoicePlanAct & { act: Name }) => string | Promise<string> };

const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const BEGAN: Readonly<Record<Began, string>> = { thinking: '', 'no-plan': NOT_NOW, 'at-work': 'The plan is being carried out. Pause or stop it first.' };
const REMOVED = { removed: '', 'not-open': NOT_NOW, 'no-step': NOT_NOW, 'already-done': 'That step was already done.', 'only-step': 'It is the only step of the plan.' } as const;
const APPROVED = {
  approved: '', 'not-open': 'This plan is no longer open.', changed: 'The plan changed meanwhile: read it again.', 'click-only': NOT_NOW, 'too-soon': NOT_NOW,
  'not-in-sight': 'All of the plan has to be in sight first: scroll to its end, or make the window larger.',
} as const;
export const REWRITING = 'It is being thought through again: wait for the new text, or cancel.';

const said = (isDone: boolean): string => (isDone ? '' : NOT_NOW);

export class PlanActs {
  readonly #deps: PlanActsDeps;

  constructor(deps: PlanActsDeps) {
    this.#deps = deps;
  }

  /** The yes, to the text the user sees. */
  approve(exact: Exact, mode: Mode): string {
    return this.#deps.board.isRewriting() ? REWRITING : APPROVED[this.#deps.plans.approve(exact, mode)];
  }

  async act(act: VoicePlanAct): Promise<string> {
    // Each name has its own act: what the type of the table says, and cannot be told of a union.
    const doing: (act: never) => string | Promise<string> = this.#doing[act.act];
    return doing(act as never);
  }

  readonly #doing: Doing = {
    'remove-step': ({ step }) => REMOVED[this.#deps.plans.removeStep(step)],
    explain: ({ step }) => BEGAN[this.#deps.board.explain(step)],
    'explain-all': () => BEGAN[this.#deps.board.explain(null)],
    change: ({ wanted }) => BEGAN[this.#deps.board.change(wanted)],
    'think-with': ({ provider }) => BEGAN[this.#deps.board.thinkWith(provider)],
    'think-again': () => BEGAN[this.#deps.board.again()],
    'cancel-thinking': () => said(this.#deps.board.cancel()),
    stop: () => said(this.#deps.plans.stop()),
    pause: () => said(this.#deps.plans.pause()),
    resume: () => said(this.#deps.plans.resume()),
    'step-done': () => said(this.#deps.work.stepDone()),
    'try-again': () => said(this.#deps.work.tryAgain()),
    'open-session': async ({ sessionId }) => ((await this.#deps.openSession(sessionId)) ? '' : 'The session could not be shown now.'),
  };
}
