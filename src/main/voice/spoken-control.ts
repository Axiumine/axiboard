// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a phrase of the vocabulary does, which depends on what is open: a
// question of the voice, a plan that waits for the yes or is being carried out,
// a list to pick from. With nothing open a yes does nothing, and goes on to the
// model as anything else that is said. Everything said comes here first, and the
// model never does: it cannot say yes in the user's place. The wish to have a
// task thought through, or its plan otherwise, is heard here too (plan-words.ts).

import type { Confirmations, SpokenAnswer } from '../manage/confirmations';
import type { Approval, Mode, PlanProposals, PlanView } from '../manage/plan-proposals';
import type { Board, Began } from '../reasoning/board';
import type { PlanWork, SaidDone } from '../reasoning/plan-work';
import type { SaidWhere, ShowWhere } from '../show-where/show-where';
import type { OpenedBy } from '../listening/listener';
import { mayDecide } from './levels';
import { OfferedList } from './offered-list';
import { planWordsIn, type OnBoard, type PlanWords } from './plan-words';
import type { Undone, VoiceChanges } from './voice-changes';
import { controlIn, type Control, type Word } from './vocabulary';
import { VOICE_ID } from './voice-id';

/** What was decided, for the voice to say. Of 'answered', what follows is the request's (voice-control.ts). */
export type Heard =
  | { did: 'answered'; yes: boolean }
  | { did: 'approved'; mode: Mode }
  /** It counted for nothing: only a click answers, or it was said before what it answers could be read. */
  | { did: 'click-only' | 'too-soon' }
  /** Always listening heard it, and it is a yes: a sound of the computer can say it too. `how`: what the user does instead. */
  | { did: 'by-hand'; how: string }
  /** No window in front of the user shows what it answers: it is to be shown, and answered then. */
  | { did: 'look-first' }
  /** A question and a plan both wait: a yes would be for one of the two. */
  | { did: 'which-one' }
  /** The plan uses the screen: "do it", or "guide me"? */
  | { did: 'who-does-it' }
  /** The question or the plan was taken away. */
  | { did: 'withdrawn' }
  | { did: 'stopped' | 'paused' | 'resumed' }
  /** Said of a step before the text, or the step in front, that there is now. */
  | { did: 'step-just-changed' | 'step-failed' }
  | { did: 'step-removed' | 'no-step' | 'already-done' | 'only-step'; step: number }
  | { did: 'picked'; place: number }
  | { did: 'explain' }
  | { did: 'no-step-to-explain'; step: number }
  /** Someone thinks: the board says who, and at what. */
  | { did: 'thinking'; at: 'plan' | 'change' | 'explanation' }
  /** Nobody does: with no task, with a plan at work, or with nothing to think of again. */
  | { did: 'no-task' | 'at-work' | 'nobody-thinks' }
  /** A change that may be for the plan on the board, or for the project: the user is asked which (immediate.ts). */
  | { did: 'which-plan' }
  /** Another text of the plan is being written: a yes would be for the one that goes away. */
  | { did: 'rewriting' }
  /** The plan on the board waited too long for its yes. */
  | { did: 'expired' }
  | { did: 'left-thinking' | 'step-done' | 'began-again' }
  /** The place of the step in front is looked for, and the board says what comes of it; or it is not. */
  | { did: 'looking' }
  | { did: 'not-shown'; why: string }
  | Undone;

export interface SpokenControlDeps {
  confirmations: () => Pick<Confirmations, 'list' | 'answerByVoice' | 'sessionClosed'>;
  plans: PlanProposals;
  changes: Pick<VoiceChanges, 'undoLast'>;
  board: Pick<Board, 'view' | 'think' | 'thinkWith' | 'again' | 'change' | 'explain' | 'cancel' | 'isRewriting'>;
  work: Pick<PlanWork, 'stepDoneByVoice' | 'tryAgain'>;
  where: Pick<ShowWhere, 'showByVoice'>;
  /** The names of the projects. */
  projects: () => readonly string[];
  /** How something is said with the microphone opened by hand (common/shortcuts/say-by-hand.ts). */
  byHand: (what: string) => string;
  now?: () => number;
}

/** What waits for the user's yes now, and since when. */
type Open =
  | { what: 'question'; id: string; since: number; isClickOnly: boolean }
  | { what: 'plan'; plan: PlanView; since: number }
  | { what: 'both' };

/** The words that answer what is open; the other yeses begin something by themselves. */
const APPROVES: ReadonlySet<Control['kind']> = new Set(['yes', 'do-it', 'guide']);

/** Why a yes counted for nothing. A plan that changed meanwhile has to be read again. */
const notCounted = (why: Exclude<Approval | SpokenAnswer, 'approved' | 'taken'>): Heard => {
  if (why === 'not-in-sight') return { did: 'look-first' };
  return { did: why === 'click-only' ? why : 'too-soon' };
};

/** What came of "done", by what it was said of. */
const STEP_DONE: Readonly<Record<SaidDone, Heard | null>> = { done: { did: 'step-done' }, none: null, failed: { did: 'step-failed' }, 'too-soon': { did: 'step-just-changed' } };

/** The same of "show me where". */
function heardOf({ did, whyNot }: SaidWhere): Heard | null {
  if (did === 'none') return null;
  if (did === 'not-shown') return { did, why: whyNot };
  return { did: did === 'looking' ? did : 'step-just-changed' };
}

export class SpokenControl {
  readonly #deps: SpokenControlDeps;
  /** What there is to choose from: "the second one", or a yes to the only one. */
  readonly list: OfferedList;

  constructor(deps: SpokenControlDeps) {
    this.#deps = deps;
    this.list = new OfferedList(deps.now ?? Date.now);
  }

  /** What was said, which began at `startedAt`, with the microphone opened so; null when it decides nothing, and is for the model. */
  async hear(said: string, startedAt: number, by: OpenedBy): Promise<Heard | null> {
    const control = controlIn(said);
    if (!control) return this.#think(said, planWordsIn(said, this.#onBoard()));
    if (!mayDecide(control.kind, by) && !(control.kind === 'pick' && this.list.isToOpen)) return this.#byHandOnly(control);
    if (control.kind === 'undo') return this.#deps.changes.undoLast();
    if (control.kind === 'pick') return this.#pick(control.place, startedAt);
    if (control.kind === 'pause') return this.#pause(control.orNo === true, startedAt);
    if (control.kind === 'remove-step') return this.#removeStep(control.step, startedAt);
    if (control.kind === 'explain-step') return this.#explainStep(control.step);
    return this.#decisions[control.kind](startedAt);
  }

  readonly #decisions: Readonly<Record<Exclude<Word, 'undo' | 'pause'>, (at: number) => Heard | null>> = {
    yes: at => this.#yes(null, at),
    'do-it': at => this.#yes('do-it', at),
    guide: at => this.#yes('guide', at),
    no: at => this.#no(at),
    stop: () => this.#end(),
    cancel: () => this.#end(),
    resume: () => (this.#deps.plans.resume() ? { did: 'resumed' } : null),
    explain: () => this.#explain(),
    'step-done': at => STEP_DONE[this.#deps.work.stepDoneByVoice(at)],
    'show-where': at => heardOf(this.#deps.where.showByVoice(at)),
    again: () => this.#again(),
  };

  /** A yes that always listening heard counts for nothing. With nothing to say it to, it is no yes. */
  #byHandOnly(control: Control): Heard | null {
    return this.#isYesToSomething(control) ? { did: 'by-hand', how: this.#deps.byHand('it') } : this.#expired(control);
  }

  #isYesToSomething(control: Control): boolean {
    if (control.kind === 'pick') return control.place <= this.list.count();
    if (control.kind === 'resume') return this.#deps.plans.current()?.state === 'paused';
    return !APPROVES.has(control.kind) || this.#open() !== null || this.list.count() > 0;
  }

  /** The plan that a yes is for waited too long. */
  #expired({ kind }: Pick<Control, 'kind'>): Heard | null {
    return APPROVES.has(kind) && this.#deps.board.view()?.plan?.state === 'expired' ? { did: 'expired' } : null;
  }

  #open(): Open | null {
    const asked = this.#deps.confirmations().list().find(({ sessionId }) => sessionId === VOICE_ID);
    const plan = this.#deps.plans.current();
    const isPlanOpen = plan?.state === 'proposed';
    // A plan that is being written again takes no yes: what is said is for the question.
    if (asked) return isPlanOpen && !this.#deps.board.isRewriting() ? { what: 'both' } : { what: 'question', id: asked.id, since: asked.askedAt, isClickOnly: asked.answers !== 'voice-or-click' };
    return isPlanOpen ? { what: 'plan', plan, since: plan.proposedAt } : null;
  }

  /** A yes, which for a plan may say who does it. */
  #yes(mode: Mode | null, at: number): Heard | null {
    const open = this.#open();
    if (!open) return this.#yesToNothing(mode, at);
    if (open.what === 'both') return { did: 'which-one' };
    if (open.what === 'plan') return !mode && this.list.count() > 0 ? this.#yesToList(at) : this.#approve(open.plan, mode, at);
    // "Guide me" answers no question.
    return mode === 'guide' ? null : this.#answer(open.id, true, at);
  }

  /** The list came after the plan, which a yes to it must not approve. */
  #yesToList(at: number): Heard | null {
    return this.list.count() === 1 ? this.#pick(1, at) : { did: 'which-one' };
  }

  /** No question and no plan waits: it is for the only line of a list, or for a plan that no longer does. */
  #yesToNothing(mode: Mode | null, at: number): Heard | null {
    if (mode !== 'guide' && this.list.count() === 1) return this.#pick(1, at);
    return this.#expired({ kind: 'yes' });
  }

  #approve(plan: PlanView, mode: Mode | null, at: number): Heard {
    if (this.#deps.board.isRewriting()) return { did: 'rewriting' };
    if (!mode && plan.apps.length) return { did: 'who-does-it' };
    const wanted = mode ?? 'do-it';
    const approval = this.#deps.plans.approveByVoice(wanted, at);
    if (approval === 'approved') return { did: 'approved', mode: wanted };
    return notCounted(approval);
  }

  #no(at: number): Heard | null {
    const open = this.#open();
    if (!open) return this.#noneOfTheList();
    if (open.what === 'both') return { did: 'which-one' };
    // A list came after the plan: the no is for the list alone.
    const ofTheList = open.what === 'plan' ? this.#noneOfTheList() : null;
    if (ofTheList) return ofTheList;
    if (at < open.since) return { did: 'too-soon' };
    if (open.what === 'plan') return this.#end();
    if (!open.isClickOnly) return this.#answer(open.id, false, at);
    // Where only a click is a yes, a spoken no still takes the question away, and nothing else.
    this.#deps.confirmations().sessionClosed(VOICE_ID);
    return { did: 'withdrawn' };
  }

  /** "Wait" holds the plan that is being carried out; "no, wait" with none is a no to what is open. */
  #pause(orNo: boolean, at: number): Heard | null {
    if (this.#deps.plans.pause()) return { did: 'paused' };
    return orNo ? this.#no(at) : null;
  }

  /** A no to a list is for the list alone. */
  #noneOfTheList(): Heard | null {
    if (!this.list.count()) return null;
    this.list.offer(0);
    return { did: 'withdrawn' };
  }

  #answer(id: string, yes: boolean, at: number): Heard | null {
    const answer = this.#deps.confirmations().answerByVoice(id, yes, at);
    if (answer === 'taken') return { did: 'answered', yes };
    return answer === 'not-open' ? null : notCounted(answer);
  }

  /** Everything of the voice's that is open or at work: said in a hurry, it is not asked which. */
  #end(): Heard | null {
    const { board, confirmations, plans } = this.#deps;
    const wasOpen = this.#open() !== null || this.list.count() > 0;
    this.list.offer(0);
    confirmations().sessionClosed(VOICE_ID);
    // What is being thought of alone ends first: the plan there is waits as it did.
    if (board.cancel()) return { did: 'left-thinking' };
    if (plans.stop() && plans.current()?.state === 'stopped') return { did: 'stopped' };
    return wasOpen ? { did: 'withdrawn' } : null;
  }

  #explain(): Heard | null {
    const open = this.#open();
    if (open && open.what !== 'plan') return { did: 'explain' };
    return this.#deps.board.explain(null) === 'thinking' ? { did: 'thinking', at: 'explanation' } : null;
  }

  #explainStep(step: number): Heard | null {
    if (!this.#deps.plans.isOpen()) return null;
    return this.#deps.board.explain(step) === 'thinking' ? { did: 'thinking', at: 'explanation' } : { did: 'no-step-to-explain', step };
  }

  // --- What is thought through (reasoning/board.ts) ---

  #onBoard(): OnBoard | null {
    const { plans, projects } = this.#deps;
    const plan = plans.isOpen() ? plans.current() : null;
    return plan && { questions: plan.content.questions, projects: projects() };
  }

  /** The plan on the board, written again as the user wants it. */
  changeBoard(wanted: string): Heard {
    return this.#began(this.#deps.board.change(wanted), 'change');
  }

  #think(said: string, words: PlanWords | null): Heard | null {
    if (!words) return null;
    const { board } = this.#deps;
    if (words.wants === 'which-plan') return { did: 'which-plan' };
    if (words.wants === 'change') return this.changeBoard(said);
    if (words.wants === 'think-with') return this.#began(board.thinkWith(words.provider), 'plan');
    return words.hasTask ? this.#began(board.think(said), 'plan') : { did: 'no-task' };
  }

  #began(began: Began, at: 'plan' | 'change'): Heard {
    if (began !== 'thinking') return { did: began === 'at-work' ? began : 'nobody-thinks' };
    // A yes from now on is not for a list that was there.
    this.list.offer(0);
    return { did: 'thinking', at };
  }

  /** What did not come of the thinking, or the step that failed. */
  #again(): Heard | null {
    const { board, work } = this.#deps;
    return board.again() === 'thinking' || work.tryAgain() ? { did: 'began-again' } : null;
  }

  #pick(place: number, at: number): Heard | null {
    const picked = this.list.pick(place, at);
    if (picked === 'none') return null;
    return picked === 'picked' ? { did: 'picked', place } : notCounted(picked);
  }

  #removeStep(step: number, at: number): Heard | null {
    const answer = this.#deps.plans.removeStepByVoice(step, at);
    if (answer === 'not-open') return null;
    if (answer === 'too-soon' || answer === 'changed') return { did: 'step-just-changed' };
    return { did: answer === 'removed' ? 'step-removed' : answer, step };
  }
}
