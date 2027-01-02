// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan the user is asked to approve, and what was approved. There is one at
// a time. A yes is for one revision of it and its hash: any change makes a new
// revision, which nobody approved yet. A step is done only with an ApprovedStep,
// which only begin() makes, out of the frozen copy the user said yes to: what
// uses the screen or starts a session takes one, so nothing else can ask for it.
// What was done, or begun, stays so in a new text that has the step as it was.
//
// It is kept in memory alone, and goes with the app: a plan holds what was said.

import { randomUUID } from 'node:crypto';
import type { Answers } from '../../common/ipc/confirmations-api';
import { present } from '../../common/present';
import { refuse } from '../session-control-messages';
import { SPOKEN_WAIT_MS, whyNotHeard } from './confirmations';
import { appsOf, hashOf, withoutStep, type PlanContent, type PlanStep } from './plan-content';
import { Sight } from './sight';

/** A plan nobody answers, or that stands still, is over after this long. */
export const PLAN_MS = 30 * 60 * 1000;

/** Who does the steps: the app, or the user, whom the app shows them to. */
export type Mode = 'do-it' | 'guide';
/** One text of a plan, as whoever answers saw it. */
export interface Exact {
  id: string;
  revision: number;
  hash: string;
}

export type PlanState = 'proposed' | 'approved' | 'paused' | 'done' | 'stopped' | 'withdrawn' | 'expired';
export type StepState = 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
/** What became of an approval. 'changed': it was for another text than the one there is. 'not-in-sight': no window shows all of it. 'too-soon': it was said before the plan could be read. */
export type Approval = 'approved' | 'not-open' | 'changed' | 'not-in-sight' | 'click-only' | 'too-soon';

/** What became of a step the user takes out. */
export type Removal = 'removed' | 'not-open' | 'changed' | 'no-step' | 'already-done' | 'only-step';

export interface PlanView extends Exact {
  state: PlanState;
  /** Null until it is approved. */
  mode: Mode | null;
  answers: Answers;
  /** The same without what the plan itself does: how high its conversation puts a yes. */
  level: Answers;
  content: PlanContent;
  /** The apps it uses the screen of: with any, the user must say who does it. */
  apps: string[];
  /** `key`: the same in every text of the plan that has the step as it was. */
  steps: { id: string; key: string; state: StepState }[];
  /** Since when it says what it says now. */
  proposedAt: number;
  expiresAt: number;
  /** A paired device approved it, or had it go on: whoever did is not known for sure, so the screen takes a yes of its own (screen-control-wiring.ts). */
  isFromDevice: boolean;
}

interface PlanProposalsDeps {
  /** The plan changed, or its state, or that of a step. */
  changed: (plan: PlanView) => void;
  now?: () => number;
}

/** How far a step is. `key` is the same in every text of the plan that has the step as it was. */
interface Progress {
  key: string;
  state: StepState;
}

interface Kept extends Exact {
  content: PlanContent;
  /** How high this conversation puts a yes. What the plan itself does may put it higher. */
  level: Answers;
  state: PlanState;
  mode: Mode | null;
  /** The user lets plans begin with no question: this one, and what is left of it without a step. */
  isPermitted: boolean;
  isFromDevice: boolean;
  sight: Sight;
  steps: Map<string, Progress>;
  running: ApprovedStep | null;
  proposedAt: number;
  touchedAt: number;
}

/** A step the user said yes to. Only PlanProposals makes one: elsewhere it is a type alone. */
class ApprovedStep {
  readonly #key: string;
  readonly mode: Mode;
  readonly step: PlanStep;
  /** Its place in the plan the user approved, from 1. */
  readonly place: number;

  constructor(key: string, mode: Mode, { step, place }: { step: PlanStep; place: number }) {
    this.#key = key;
    this.mode = mode;
    this.step = step;
    this.place = place;
    Object.freeze(this);
  }

  /** The same when it is begun again, also in another text of the plan that has it as it was: what it already started is told by this. */
  get key(): string {
    return this.#key;
  }
}
export type { ApprovedStep };

const NONE = 'There is no plan the user can approve. Propose one.';
const NOT_APPROVED = 'The user has not approved this plan as it is now, so nothing of it may be done. Wait for their answer.';
const AT_WORK = 'A plan is being carried out. The user has to stop it before another one.';
const IN_A_STEP = 'A step of the plan is being done now, so it cannot be changed. The user has to pause or stop it first.';
const NO_LONGER = 'This step may not go on: the user stopped the plan, paused it, or it was changed.';

/** Whether both are the same text of the same plan. */
export const isSame = (a: Exact, b: Exact): boolean => a.id === b.id && a.revision === b.revision && a.hash === b.hash;
const OPEN: ReadonlySet<PlanState> = new Set(['proposed', 'approved', 'paused']);

const notBegun = (): Progress => ({ key: randomUUID(), state: 'waiting' });
const isAllDone = ({ steps }: Kept): boolean => [...steps.values()].every(({ state }) => state === 'done');
/** What deletes, moves, overwrites or publishes something is approved with a click, whoever thought of it. */
const answersOf = ({ level, content }: Pick<Kept, 'level' | 'content'>): Answers => (content.steps.some(({ marks }) => marks.length) ? 'click' : level);
/** All a step says and nothing else: its id is only its place in one text. */
const saysOf = ({ text, apps, sessions }: PlanStep): string => JSON.stringify([text, apps, sessions]);

/** Where the steps of a new text are: one that says exactly what one of the text before said is done if that was, and anything else begins again. */
function carriedOver({ content, steps: before }: Kept, next: PlanContent): Map<string, Progress> {
  const left = content.steps.map((step) => ({ says: saysOf(step), was: before.get(step.id) }));
  return new Map(
    next.steps.map((step) => {
      const at = left.findIndex(({ says }) => says === saysOf(step));
      const was = at < 0 ? undefined : left.splice(at, 1)[0]?.was;
      return [step.id, was ? { key: was.key, state: was.state === 'done' ? 'done' : 'waiting' } : notBegun()];
    }),
  );
}

/** The same steps without one: none of what began waits again. */
const withoutProgress = ({ steps }: Kept, id: string): Map<string, Progress> => new Map([...steps].filter(([stepId]) => stepId !== id).map(([stepId, { key, state }]) => [stepId, { key, state: state === 'running' || state === 'failed' ? 'stopped' : state }]));

/** Where a new text of a plan begins. One that is let begin waits only for the end of the user's own pause. */
const startOf = (isPermitted: boolean, isPaused: boolean): Pick<Kept, 'state' | 'mode'> => {
  if (!isPermitted) return { state: 'proposed', mode: null };
  return { state: isPaused ? 'paused' : 'approved', mode: 'do-it' };
};

export class PlanProposals {
  private readonly deps: PlanProposalsDeps;
  private kept: Kept | null = null;
  private timer: NodeJS.Timeout | undefined;

  constructor(deps: PlanProposalsDeps) {
    this.deps = deps;
  }

  /** The last plan, also when it is over. */
  current(): PlanView | null {
    this.endIfOld();
    return this.kept && this.viewOf(this.kept);
  }

  /** Whether something may still come of it. */
  isOpen(): boolean {
    return this.open() !== null;
  }

  // --- What the model may do: write it, and nothing that says yes ---

  /**
   * Puts a plan in the place of one the user has not approved. `level`: how high this conversation puts a yes (voice/levels.ts).
   * `isPermitted`: the user allowed all of it in the settings (voice/permissions.ts), so it begins at once.
   */
  propose(content: PlanContent, level: Answers, isPermitted = false): PlanView {
    this.endIfOld();
    if (this.kept?.state === 'approved' || this.kept?.state === 'paused') refuse(AT_WORK);
    if (this.kept?.state === 'proposed') this.end(this.kept, 'withdrawn');
    return this.put({ id: randomUUID(), revision: 0 }, { content, level, isPermitted, steps: new Map(content.steps.map(({ id }) => [id, notBegun()])) });
  }

  /** Another text for the plan, never under a step that is being done: a yes to the one before is for nothing now. */
  revise(content: PlanContent, level: Answers, isPermitted = false): PlanView {
    const plan = this.open() ?? refuse(NONE);
    if (plan.state === 'approved' && plan.running) refuse(IN_A_STEP);
    return this.put(plan, { content, level: level === 'click' ? level : plan.level, isPermitted, steps: carriedOver(plan, content) });
  }

  // --- What the user may do ---

  /** A page shows all of this text of the plan, with nothing over it, or does not any more (sight.ts). */
  inSight(exact: Exact, page: number, isInSight: boolean): void {
    const plan = this.open();
    if (plan && isSame(plan, exact)) plan.sight.tell(page, isInSight, this.now());
  }

  /** A click on the computer. `exact` is what the window showed, which says so of all of it (inSight). */
  approve(exact: Exact, mode: Mode): Approval {
    const plan = this.open();
    if (plan?.state !== 'proposed') return 'not-open';
    if (!isSame(plan, exact)) return 'changed';
    if (plan.sight.since(this.now()) === null) return 'not-in-sight';
    this.touch(Object.assign(plan, { state: 'approved', mode }));
    return 'approved';
  }

  /** The same, pressed on a paired device. `exact` is what the device showed, which no window here can tell. */
  approveFromDevice(exact: Exact, mode: Mode): Approval {
    const plan = this.open();
    if (plan?.state !== 'proposed') return 'not-open';
    if (!isSame(plan, exact)) return 'changed';
    this.touch(Object.assign(plan, { state: 'approved', mode, isFromDevice: true }));
    return 'approved';
  }

  /** What comes next of it was asked for on a paired device. */
  goesOnFromDevice(): void {
    const plan = this.open();
    if (plan) plan.isFromDevice = true;
  }

  /** The same, said: only where this conversation lets it be, and once the plan could be read. */
  approveByVoice(mode: Mode, spokenAt: number): Approval {
    const plan = this.open();
    if (plan?.state !== 'proposed') return 'not-open';
    if (answersOf(plan) !== 'voice-or-click') return 'click-only';
    return whyNotHeard(spokenAt, plan.sight, this.now()) ?? this.approve(plan, mode);
  }

  /** From now on only a click approves it: a text others wrote came into the conversation. */
  clickOnly(): void {
    const plan = this.open();
    if (plan?.level === 'voice-or-click') this.touch(Object.assign(plan, { level: 'click' }));
  }

  /** The user takes a step out of the text they see. What was done stays done, and with nothing else left the plan is done. */
  removeStep(exact: Exact, stepId: string): Removal {
    const plan = this.open();
    if (!plan) return 'not-open';
    if (!isSame(plan, exact)) return 'changed';
    const step = plan.content.steps.find(({ id }) => id === stepId);
    if (!step) return 'no-step';
    if (plan.steps.get(step.id)?.state === 'done') return 'already-done';
    if (plan.content.steps.length === 1) return 'only-step';
    this.put(plan, { content: withoutStep(plan.content, step.id), level: plan.level, isPermitted: plan.isPermitted, steps: withoutProgress(plan, step.id) });
    return 'removed';
  }

  /** The same, said by its place in the list, from 1: said before this text could be read, it is a place in the one before. */
  removeStepByVoice(place: number, spokenAt: number): Removal | 'too-soon' {
    const plan = this.open();
    if (!plan) return 'not-open';
    if (spokenAt < plan.proposedAt + SPOKEN_WAIT_MS) return 'too-soon';
    return this.removeStep(plan, plan.content.steps.find((_step, index) => index === place - 1)?.id ?? '');
  }

  /** A plan that waits for the yes is taken away; one that is being carried out stops, with the step it is at. */
  stop(): boolean {
    const plan = this.open();
    if (plan) this.end(plan, plan.state === 'proposed' ? 'withdrawn' : 'stopped');
    return plan !== null;
  }

  pause(): boolean {
    return this.turn('approved', 'paused');
  }

  /** The same text goes on: the yes was for it. */
  resume(): boolean {
    return this.turn('paused', 'approved');
  }

  // --- What carries it out ---

  /** The step to do now, out of what was approved. `exact` is what whoever asks believes was: any other text ends the call. */
  begin(exact: Exact, stepId: string): ApprovedStep {
    const plan = this.open();
    if (plan?.state !== 'approved' || !plan.mode || !isSame(plan, exact)) return refuse(NOT_APPROVED);
    if (plan.running) refuse('A step is being done already. One at a time.');
    const index = plan.content.steps.findIndex(({ id }) => id === stepId);
    const progress = plan.steps.get(stepId) ?? refuse('The plan has no such step.');
    const step = present(plan.content.steps[index], 'step of a plan');
    if (progress.state === 'done') refuse('This step is done already.');
    if (plan.content.steps.slice(0, index).some(({ id }) => plan.steps.get(id)?.state !== 'done')) refuse('The steps before this one are not done yet.');
    plan.running = new ApprovedStep(progress.key, plan.mode, { step, place: index + 1 });
    progress.state = 'running';
    this.touch(plan);
    return plan.running;
  }

  /** Whether a step may go on now: to be asked before each thing it does, as the user may stop it in between. */
  mayGoOn(step: ApprovedStep): boolean {
    const plan = this.open();
    return plan?.state === 'approved' && plan.running === step;
  }

  /** The same, or the call ends. */
  check(step: ApprovedStep): void {
    if (!this.mayGoOn(step)) refuse(NO_LONGER);
  }

  /** Whether a step may use the screen of an app, by its name as the plan has it: only where the app does the steps, and only one written in this one. */
  mayUseApp(step: ApprovedStep, app: string): boolean {
    return this.mayGoOn(step) && step.mode === 'do-it' && step.step.apps.includes(app);
  }

  /** How a step ended, also while the plan is paused. One that failed, or that a pause stopped, may be begun again: it is the same approved step. */
  finish(step: ApprovedStep, outcome: 'done' | 'failed' | 'stopped'): void {
    const plan = this.open();
    if (plan?.running !== step) return refuse(NO_LONGER);
    this.leave(plan, outcome);
    this.goOn(plan);
  }

  // --- Inside ---

  /** A text to approve, or that is let begin, in the place of the one before. */
  private put({ id, revision: before }: Pick<Exact, 'id' | 'revision'>, { content, level, isPermitted, steps }: Pick<Kept, 'content' | 'level' | 'isPermitted' | 'steps'>): PlanView {
    const revision = before + 1;
    const now = this.now();
    const isSamePlan = this.kept?.id === id;
    const isPaused = isSamePlan && this.kept?.state === 'paused';
    this.kept = {
      id,
      revision,
      hash: hashOf(id, revision, content),
      content,
      level,
      isPermitted,
      isFromDevice: isSamePlan && this.kept?.isFromDevice === true,
      steps,
      ...startOf(isPermitted, isPaused),
      sight: new Sight(),
      running: null,
      proposedAt: now,
      touchedAt: now,
    };
    return this.goOn(this.kept);
  }

  /** After a step, or a new text: with nothing left to do, it is done. */
  private goOn(plan: Kept): PlanView {
    return isAllDone(plan) ? this.end(plan, 'done') : this.touch(plan);
  }

  /** The step it was at is no longer being done. */
  private leave(plan: Kept, state: StepState): void {
    const progress = plan.running && plan.steps.get(plan.running.step.id);
    if (progress) progress.state = state;
    plan.running = null;
  }

  private turn(from: PlanState, to: PlanState): boolean {
    const plan = this.open();
    if (plan?.state !== from) return false;
    this.touch(Object.assign(plan, { state: to }));
    return true;
  }

  /** The plan, while something may still come of it. */
  private open(): Kept | null {
    this.endIfOld();
    return this.kept && OPEN.has(this.kept.state) ? this.kept : null;
  }

  private end(plan: Kept, state: PlanState): PlanView {
    this.leave(plan, 'stopped');
    plan.state = state;
    clearTimeout(this.timer);
    return this.tell(plan);
  }

  /** A step that is being done keeps its plan, however long it takes. */
  private endIfOld(): void {
    const plan = this.kept;
    if (plan && OPEN.has(plan.state) && !plan.running && this.now() >= plan.touchedAt + PLAN_MS) this.end(plan, 'expired');
  }

  private touch(plan: Kept): PlanView {
    plan.touchedAt = this.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.endIfOld();
    }, PLAN_MS);
    this.timer.unref();
    return this.tell(plan);
  }

  private tell(plan: Kept): PlanView {
    const view = this.viewOf(plan);
    this.deps.changed(view);
    return view;
  }

  private viewOf({ id, revision, hash, state, mode, level, content, steps, proposedAt, touchedAt, isFromDevice }: Kept): PlanView {
    return {
      id,
      revision,
      hash,
      state,
      mode,
      answers: answersOf({ level, content }),
      level,
      content,
      apps: appsOf(content),
      proposedAt,
      expiresAt: touchedAt + PLAN_MS,
      isFromDevice,
      steps: [...steps].map(([stepId, progress]) => ({ id: stepId, ...progress })),
    };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}
