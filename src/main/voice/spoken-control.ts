// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a phrase of the vocabulary does, which depends on what is open: a
// question of the voice, a plan that waits for the yes or is being carried out,
// a list to pick from. With nothing open a yes does nothing, and goes on to the
// model as anything else that is said. Everything said comes here first, and the
// model never does: it cannot say yes in the user's place.

import type { Confirmations, SpokenAnswer } from '../manage/confirmations';
import type { Approval, Mode, PlanProposals, PlanView } from '../manage/plan-proposals';
import type { Undone, VoiceChanges } from './voice-changes';
import { controlIn, type Word } from './vocabulary';
import { VOICE_ID } from './voice-id';

/** What was decided, for the voice to say. Of 'answered', what follows is the request's (voice-control.ts). */
export type Heard =
  | { did: 'answered'; yes: boolean }
  | { did: 'approved'; mode: Mode }
  /** It counted for nothing: only a click answers, or it was said before what it answers could be read. */
  | { did: 'click-only' | 'too-soon' }
  /** No window in front of the user shows what it answers: it is to be shown, and answered then. */
  | { did: 'look-first' }
  /** A question and a plan both wait: a yes would be for one of the two. */
  | { did: 'which-one' }
  /** The plan uses the screen: "do it", or "guide me"? */
  | { did: 'who-does-it' }
  /** The question or the plan was taken away. */
  | { did: 'withdrawn' }
  | { did: 'stopped' | 'paused' | 'resumed' }
  | { did: 'step-removed' | 'no-step' | 'already-done' | 'only-step'; step: number }
  | { did: 'picked'; place: number }
  | { did: 'explain'; about: 'question' | 'plan' }
  | Undone;

export interface SpokenControlDeps {
  confirmations: () => Pick<Confirmations, 'list' | 'answerByVoice' | 'sessionClosed'>;
  plans: PlanProposals;
  changes: Pick<VoiceChanges, 'undoLast'>;
  now?: () => number;
}

/** What waits for the user's yes now, and since when. */
type Open =
  | { what: 'question'; id: string; since: number; isClickOnly: boolean }
  | { what: 'plan'; plan: PlanView; since: number }
  | { what: 'both' };

/** Why a yes counted for nothing. A plan that changed meanwhile has to be read again. */
const notCounted = (why: Exclude<Approval | SpokenAnswer, 'approved' | 'taken'>): Heard => {
  if (why === 'not-in-sight') return { did: 'look-first' };
  return { did: why === 'click-only' ? why : 'too-soon' };
};

export class SpokenControl {
  readonly #deps: SpokenControlDeps;
  /** The list on the screen: how many there are to pick from, and since when. */
  #list: { count: number; since: number } | null = null;

  constructor(deps: SpokenControlDeps) {
    this.#deps = deps;
  }

  /** A numbered list is on the screen: "the second one" picks from it, once. Zero takes it away. */
  offer(count: number): void {
    this.#list = count > 0 ? { count, since: (this.#deps.now ?? Date.now)() } : null;
  }

  /** What was said, which began at `startedAt`; null when it decides nothing, and is for the model. */
  async hear(said: string, startedAt: number): Promise<Heard | null> {
    const control = controlIn(said);
    if (!control) return null;
    if (control.kind === 'undo') return this.#deps.changes.undoLast();
    if (control.kind === 'pick') return this.#pick(control.place, startedAt);
    if (control.kind === 'pause') return this.#pause(control.orNo === true, startedAt);
    if (control.kind === 'remove-step') return this.#removeStep(control.step);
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
  };

  #open(): Open | null {
    const asked = this.#deps.confirmations().list().find(({ sessionId }) => sessionId === VOICE_ID);
    const plan = this.#deps.plans.current();
    const isPlanOpen = plan?.state === 'proposed';
    if (asked) return isPlanOpen ? { what: 'both' } : { what: 'question', id: asked.id, since: asked.askedAt, isClickOnly: asked.answers !== 'voice-or-click' };
    return isPlanOpen ? { what: 'plan', plan, since: plan.proposedAt } : null;
  }

  /** A yes, which for a plan may say who does it. */
  #yes(mode: Mode | null, at: number): Heard | null {
    const open = this.#open();
    if (!open) return null;
    if (open.what === 'both') return { did: 'which-one' };
    if (open.what === 'plan') return this.#approve(open.plan, mode, at);
    // "Guide me" answers no question.
    return mode === 'guide' ? null : this.#answer(open.id, true, at);
  }

  #approve(plan: PlanView, mode: Mode | null, at: number): Heard {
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
    if (!this.#list) return null;
    this.#list = null;
    return { did: 'withdrawn' };
  }

  #answer(id: string, yes: boolean, at: number): Heard | null {
    const answer = this.#deps.confirmations().answerByVoice(id, yes, at);
    if (answer === 'taken') return { did: 'answered', yes };
    return answer === 'not-open' ? null : notCounted(answer);
  }

  /** Everything of the voice's that is open or at work: said in a hurry, it is not asked which. */
  #end(): Heard | null {
    const { confirmations, plans } = this.#deps;
    const wasOpen = this.#open() !== null || this.#list !== null;
    this.#list = null;
    confirmations().sessionClosed(VOICE_ID);
    if (plans.stop() && plans.current()?.state === 'stopped') return { did: 'stopped' };
    return wasOpen ? { did: 'withdrawn' } : null;
  }

  #explain(): Heard | null {
    const open = this.#open();
    if (open && open.what !== 'plan') return { did: 'explain', about: 'question' };
    return this.#deps.plans.isOpen() ? { did: 'explain', about: 'plan' } : null;
  }

  #pick(place: number, at: number): Heard | null {
    if (!this.#list || place > this.#list.count) return null;
    if (at < this.#list.since) return { did: 'too-soon' };
    this.#list = null;
    return { did: 'picked', place };
  }

  #removeStep(step: number): Heard | null {
    const answer = this.#deps.plans.removeStep(step);
    if (answer === 'not-open') return null;
    return { did: answer === 'removed' ? 'step-removed' : answer, step };
  }
}
