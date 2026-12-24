// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan the user is asked to approve, and what was approved. There is one at
// a time. A yes is for one revision of it and its hash: any change makes a new
// revision, which nobody approved yet. A step is done only with an ApprovedStep,
// which only begin() makes, out of the frozen copy the user said yes to: what
// uses the screen or starts a session takes one, so nothing else can ask for it.
//
// It is kept in memory alone, and goes with the app: a plan holds what was said.

import { randomUUID } from 'node:crypto';
import type { Answers } from '../../common/ipc/confirmations-api';
import { refuse } from '../session-control-messages';
import { isSpokenInTime } from './confirmations';
import { appsOf, hashOf, withoutStep, type PlanContent, type PlanStep } from './plan-content';

/** A plan nobody answers, or that stands still, is over after this long. */
export const PLAN_MS = 30 * 60 * 1000;

/** Who does the steps: the app, or the user, whom the app shows them to. */
export type Mode = 'do-it' | 'guide';
/** One text of a plan, as whoever answers saw it. */
export interface Exact { id: string; revision: number; hash: string }

export type PlanState = 'proposed' | 'approved' | 'paused' | 'done' | 'stopped' | 'withdrawn' | 'expired';
export type StepState = 'waiting' | 'running' | 'done' | 'failed' | 'stopped';
/** What became of an approval. 'changed': it was for another text than the one there is. 'too-soon': it was said before the plan could be read. */
export type Approval = 'approved' | 'not-open' | 'changed' | 'click-only' | 'too-soon';

export interface PlanView extends Exact {
  state: PlanState;
  /** Null until it is approved. */
  mode: Mode | null;
  answers: Answers;
  content: PlanContent;
  /** The apps it uses the screen of: with any, the user must say who does it. */
  apps: string[];
  steps: { id: string; state: StepState }[];
  /** Since when it says what it says now. */
  proposedAt: number;
  expiresAt: number;
}

interface PlanProposalsDeps {
  /** The plan changed, or its state, or that of a step. */
  changed: (plan: PlanView) => void;
  now?: () => number;
}

interface Kept extends Exact {
  content: PlanContent;
  answers: Answers;
  state: PlanState;
  mode: Mode | null;
  inSightAt: number | null;
  steps: Map<string, StepState>;
  running: ApprovedStep | null;
  proposedAt: number;
  touchedAt: number;
}

/** A step the user said yes to. Only PlanProposals makes one: elsewhere it is a type alone. */
class ApprovedStep {
  readonly #of: Exact;
  readonly mode: Mode;
  readonly step: PlanStep;
  /** Its place in the plan the user approved, from 1. */
  readonly place: number;

  constructor(of: Exact, mode: Mode, { step, place }: { step: PlanStep; place: number }) {
    this.#of = of;
    this.mode = mode;
    this.step = step;
    this.place = place;
    Object.freeze(this);
  }

  /** The step as it was approved: the same when it is begun again, another after any change of the plan. */
  get key(): string {
    return `${this.#of.hash} ${this.step.id}`;
  }
}
export type { ApprovedStep };

const NONE = 'There is no plan the user can approve. Propose one.';
const NOT_APPROVED = 'The user has not approved this plan as it is now, so nothing of it may be done. Wait for their answer.';
const AT_WORK = 'A plan is being carried out. The user has to stop it before another one.';
const NO_LONGER = 'This step may not go on: the user stopped the plan, paused it, or it was changed.';

const isSame = (a: Exact, b: Exact): boolean => a.id === b.id && a.revision === b.revision && a.hash === b.hash;
const OPEN: ReadonlySet<PlanState> = new Set(['proposed', 'approved', 'paused']);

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

  /** Puts a plan in the place of one the user has not approved. `answers`: how high this conversation puts a yes (voice/levels.ts). */
  propose(content: PlanContent, answers: Answers): PlanView {
    this.endIfOld();
    if (this.kept?.state === 'approved' || this.kept?.state === 'paused') refuse(AT_WORK);
    if (this.kept?.state === 'proposed') this.end(this.kept, 'withdrawn');
    return this.put({ id: randomUUID(), revision: 0 }, content, answers);
  }

  /** Another text for the plan: a yes to the one before is for nothing now, and what was being done of it may not go on. */
  revise(content: PlanContent, answers: Answers): PlanView {
    const plan = this.open() ?? refuse(NONE);
    return this.put(plan, content, answers === 'click' ? answers : plan.answers);
  }

  // --- What the user may do ---

  /** A window shows all of this text of the plan. The first to do so counts. */
  inSight(exact: Exact): void {
    const plan = this.open();
    if (plan && isSame(plan, exact)) plan.inSightAt ??= this.now();
  }

  /** A click on the computer. `exact` is what the window showed. */
  approve(exact: Exact, mode: Mode): Approval {
    const plan = this.open();
    if (plan?.state !== 'proposed') return 'not-open';
    if (!isSame(plan, exact)) return 'changed';
    this.touch(Object.assign(plan, { state: 'approved', mode }));
    return 'approved';
  }

  /** The same, said: only where this conversation lets it be, and once the plan could be read. */
  approveByVoice(mode: Mode, spokenAt: number): Approval {
    const plan = this.open();
    if (plan?.state !== 'proposed') return 'not-open';
    if (plan.answers !== 'voice-or-click') return 'click-only';
    return isSpokenInTime(spokenAt, plan.inSightAt, this.now()) ? this.approve(plan, mode) : 'too-soon';
  }

  /** From now on only a click approves it: a text others wrote came into the conversation. */
  clickOnly(): void {
    const plan = this.open();
    if (plan?.answers === 'voice-or-click') this.touch(Object.assign(plan, { answers: 'click' }));
  }

  /** The user takes out the step with this place in the list, from 1. What was done stays done. */
  removeStep(place: number): 'removed' | 'not-open' | 'no-step' | 'already-done' | 'only-step' {
    const plan = this.open();
    if (!plan) return 'not-open';
    const step = plan.content.steps.find((_step, index) => index === place - 1);
    if (!step) return 'no-step';
    if (plan.steps.get(step.id) === 'done') return 'already-done';
    if (plan.content.steps.length === 1) return 'only-step';
    const before = plan.steps;
    const { steps } = this.put(plan, withoutStep(plan.content, step.id), plan.answers);
    for (const { id } of steps) if (before.get(id) === 'done') plan.steps.set(id, 'done');
    this.touch(plan);
    return 'removed';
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
    const step = plan.content.steps[index] ?? refuse('The plan has no such step.');
    if (plan.steps.get(stepId) === 'done') refuse('This step is done already.');
    if (plan.content.steps.slice(0, index).some(({ id }) => plan.steps.get(id) !== 'done')) refuse('The steps before this one are not done yet.');
    plan.running = new ApprovedStep(exact, plan.mode, { step, place: index + 1 });
    plan.steps.set(stepId, 'running');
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

  /** How a step ended, also while the plan is paused. One that failed may be begun again: it is the same approved step. */
  finish(step: ApprovedStep, outcome: 'done' | 'failed'): void {
    const plan = this.open();
    if (plan?.running !== step) return refuse(NO_LONGER);
    plan.running = null;
    plan.steps.set(step.step.id, outcome);
    if ([...plan.steps.values()].every(state => state === 'done')) this.end(plan, 'done');
    else this.touch(plan);
  }

  // --- Inside ---

  private put({ id, revision: before }: Pick<Exact, 'id' | 'revision'>, content: PlanContent, answers: Answers): PlanView {
    const revision = before + 1;
    const now = this.now();
    const plan: Kept = {
      id, revision, hash: hashOf(id, revision, content), content, answers, state: 'proposed', mode: null, inSightAt: null,
      steps: new Map(content.steps.map(step => [step.id, 'waiting'])), running: null, proposedAt: now, touchedAt: now,
    };
    this.kept = this.kept?.id === id ? Object.assign(this.kept, plan) : plan;
    return this.touch(this.kept);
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

  private end(plan: Kept, state: PlanState): void {
    if (plan.running) plan.steps.set(plan.running.step.id, 'stopped');
    Object.assign(plan, { state, running: null });
    clearTimeout(this.timer);
    this.deps.changed(this.viewOf(plan));
  }

  /** A step that is being done keeps its plan, however long it takes. */
  private endIfOld(): void {
    const plan = this.kept;
    if (plan && OPEN.has(plan.state) && !plan.running && this.now() >= plan.touchedAt + PLAN_MS) this.end(plan, 'expired');
  }

  private touch(plan: Kept): PlanView {
    plan.touchedAt = this.now();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.endIfOld(); }, PLAN_MS);
    this.timer.unref();
    const view = this.viewOf(plan);
    this.deps.changed(view);
    return view;
  }

  private viewOf({ id, revision, hash, state, mode, answers, content, steps, proposedAt, touchedAt }: Kept): PlanView {
    return {
      id, revision, hash, state, mode, answers, content, apps: appsOf(content), proposedAt, expiresAt: touchedAt + PLAN_MS,
      steps: [...steps].map(([stepId, stepState]) => ({ id: stepId, state: stepState })),
    };
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }
}
