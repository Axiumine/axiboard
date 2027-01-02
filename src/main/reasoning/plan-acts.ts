// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// All the user may do with the board, by a click: what they say goes through
// voice/spoken-control.ts to the same things. Each answers why it was not done,
// in words for the user, or nothing.

import type { VoicePlanAct } from '../../common/ipc/voice-plan-api';
import type { Exact, Mode, PlanProposals } from '../manage/plan-proposals';
import type { ShowWhere } from '../show-where/show-where';
import type { Began, Board } from './board';
import type { PlanWork } from './plan-work';

export interface PlanActsDeps {
  board: Pick<Board, 'think' | 'thinkWith' | 'again' | 'change' | 'explain' | 'cancel' | 'isRewriting' | 'askedFromDevice'>;
  work: Pick<PlanWork, 'stepDone' | 'tryAgain' | 'isAtScreen'>;
  where: Pick<ShowWhere, 'show'>;
  plans: Pick<PlanProposals, 'approve' | 'approveFromDevice' | 'goesOnFromDevice' | 'removeStep' | 'stop' | 'pause' | 'resume'>;
  /** Shows a session to the user; false when it could not. */
  openSession: (sessionId: string) => Promise<boolean>;
}

type Act = VoicePlanAct['act'];
type Named<Name extends Act> = { [Each in Name]: VoicePlanAct & { act: Each } }[Name];
type Doing = { [Name in Act]: (act: Named<Name>) => string | Promise<string> };

const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const BEGAN: Readonly<Record<Began, string>> = { thinking: '', 'no-plan': NOT_NOW, 'at-work': 'The plan is being carried out. Pause or stop it first.' };
const REMOVED = { removed: '', 'not-open': NOT_NOW, changed: 'The plan changed meanwhile: look at it again.', 'no-step': NOT_NOW, 'already-done': 'That step was already done.', 'only-step': 'It is the only step of the plan.' } as const;
const APPROVED = {
  approved: '',
  'not-open': 'This plan is no longer open.',
  changed: 'The plan changed meanwhile: read it again.',
  'click-only': NOT_NOW,
  'too-soon': NOT_NOW,
  'not-in-sight': 'All of the plan has to be in sight first: scroll to its end, or make the window larger.',
} as const;
const REWRITING = 'It is being thought through again: wait for the new text, or cancel.';

/** What is done at the computer alone: a look at its screen, and a session in its window. */
const ONLY_HERE: ReadonlySet<Act> = new Set<Act>(['show-where', 'open-session']);
const NOT_FROM_DEVICE = 'This is done at the computer.';
const AT_SCREEN = 'It was paused while it used the mouse and the keyboard: have it go on at the computer, or stop it.';
/** What ends or holds something, or only reads: it starts nothing. */
const STARTS_NOTHING: ReadonlySet<Act> = new Set<Act>(['stop', 'pause', 'cancel-thinking', 'explain', 'explain-all', 'remove-step']);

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

  /** The yes of a paired device, to the text it shows. */
  approveFromDevice(exact: Exact, mode: Mode): string {
    return this.#deps.board.isRewriting() ? REWRITING : APPROVED[this.#deps.plans.approveFromDevice(exact, mode)];
  }

  /** The rest, from there. What goes on after it takes a yes of its own for the screen, whatever the settings allow. */
  async actFromDevice(act: VoicePlanAct): Promise<string> {
    const { board, plans, work } = this.#deps;
    if (ONLY_HERE.has(act.act)) return NOT_FROM_DEVICE;
    // The yes it had there holds for some minutes, and is not for who is far to use.
    if (act.act === 'resume' && work.isAtScreen()) return AT_SCREEN;
    if (!STARTS_NOTHING.has(act.act)) {
      plans.goesOnFromDevice();
      board.askedFromDevice();
    }
    return this.act(act);
  }

  async act<Name extends Act>(act: Named<Name>): Promise<string> {
    const name: Name = act.act;
    return this.#doing[name](act);
  }

  readonly #doing: Doing = {
    'remove-step': ({ plan, stepId }) => REMOVED[this.#deps.plans.removeStep(plan, stepId)],
    explain: ({ step }) => BEGAN[this.#deps.board.explain(step)],
    'explain-all': () => BEGAN[this.#deps.board.explain(null)],
    change: ({ wanted }) => BEGAN[this.#deps.board.change(wanted)],
    'think-with': ({ provider }) => BEGAN[this.#deps.board.thinkWith(provider)],
    'think-again': () => BEGAN[this.#deps.board.again()],
    'cancel-thinking': () => said(this.#deps.board.cancel()),
    stop: () => said(this.#deps.plans.stop()),
    pause: () => said(this.#deps.plans.pause()),
    resume: () => said(this.#deps.plans.resume()),
    'step-done': ({ plan, stepId }) => said(this.#deps.work.stepDone(plan, stepId)),
    'show-where': (asked) => this.#deps.where.show(asked),
    'try-again': () => said(this.#deps.work.tryAgain()),
    'open-session': async ({ sessionId }) => ((await this.#deps.openSession(sessionId)) ? '' : 'The session could not be shown now.'),
  };
}
