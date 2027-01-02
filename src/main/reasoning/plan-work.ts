// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An approved plan, carried out step after step. The sessions of a step start
// together, and the next step waits until each has finished its work. A step
// with none is the user's to do, and so is every one when they asked to be
// guided, or one that uses the screen while nothing here can. Nothing is
// done but through a step PlanProposals gives (manage/plan-proposals.ts).

import { setTimeout as delay } from 'node:timers/promises';
import type { Answers } from '../../common/ipc/confirmations-api';
import { present } from '../../common/present';
import { NEVER, whyNever } from '../hands/never';
import { SPOKEN_WAIT_MS } from '../manage/confirmations';
import type { PlanStep } from '../manage/plan-content';
import { isSame, type ApprovedStep, type Exact, type PlanProposals, type PlanView } from '../manage/plan-proposals';
import { NotSeen } from '../screen/not-seen';
import { Refusal } from '../session-control-messages';
import type { SessionControl } from '../session-control';
import { NotStarted, type Started, type VoiceSessions } from '../voice/voice-sessions';
import { ReasoningProblem } from './problem';

export interface PlanWorkDeps {
  plans: PlanProposals;
  sessions: Pick<VoiceSessions, 'startThoseOf'>;
  live: Pick<SessionControl['shared']['live'], 'waitFor'>;
  /** A step has something new to say of itself. */
  changed: () => void;
  log: { error(...args: unknown[]): void };
}

/** What uses the screen for a step (screen-control/control.ts). */
export interface ScreenWork {
  /** The key of the step that uses it now, also while it is paused; null when none does. */
  readonly key: string | null;
  /** Why it cannot now; '' when it can. */
  whyNot(): string;
  /** '' once the step is done, or why it is not. It is not told of a pause, but goes on after one. */
  carryOut(step: ApprovedStep, signal: AbortSignal): Promise<string>;
  /** What left the computer for a step, for the user to read; '' for nothing. */
  whatLeft(key: string): string;
  /** The plan changed: it was paused, or goes on. */
  follow(): void;
  /** The user took back their yes to whoever thinks. */
  disallowed(provider: string): void;
}

const HOUR = 3600;
/** How often a session that waits for the user is looked at again. */
const LOOK_AGAIN_MS = 2000;
const ENDED = 'One of its sessions was closed before it had finished. Try again starts another in its place. If its work is done, press Done.';
const NO_SCREEN = 'Axiboard cannot use the screen now.';
const WENT_WRONG = 'Something went wrong, and it was not done.';

/** The apps of a step that are never used, by the names the plan gives them, with why. */
export function neverOf(apps: readonly string[]): { app: string; why: string }[] {
  return apps.flatMap((app) => {
    const why = whyNever({ app, title: '', isOurs: false });
    return why ? [{ app, why: NEVER[why] }] : [];
  });
}

/** How a step ended, and why it is not done. */
interface Ended {
  outcome: 'done' | 'failed' | 'stopped';
  why: string;
}

/** The step the user does now, of a plan they asked to be guided through. */
export interface Guided {
  /** The text they approved. */
  plan: Exact;
  goal: string;
  step: PlanStep;
  /** The same in every text of the plan that has the step as it was. */
  key: string;
  /** Its place in the plan, from 1. */
  place: number;
  /** Since when it is the one to do. */
  since: number;
  /** How high the conversation of the plan puts a yes. */
  level: Answers;
}

type StepNow = PlanView['steps'][number] & { isYours: boolean };

/** What became of "done", said. */
export type SaidDone = 'done' | 'none' | 'failed' | 'too-soon';

export class PlanWork {
  readonly #deps: PlanWorkDeps;
  /** Why a step failed, by its key. */
  readonly #notes = new Map<string, string>();
  #ending = new AbortController();
  /** The step to do now, and since when it is that. */
  #front: { key: string | null; since: number } = { key: null, since: 0 };
  #screen: ScreenWork | null = null;

  constructor(deps: PlanWorkDeps) {
    this.#deps = deps;
  }

  /** The user took back their yes to whoever thinks: a step that shows them the screen is over. */
  disallowed(provider: string): void {
    this.#screen?.disallowed(provider);
  }

  /** What uses the screen is made after this; null when nothing does any more. */
  useScreen(screen: ScreenWork | null): void {
    this.#screen = screen;
  }

  /** The plan changed: the step to do now begins, or what followed one that was stopped ends. */
  follow(plan: PlanView): void {
    if (plan.state !== 'approved' && plan.state !== 'paused') this.#stopFollowing();
    const step = this.#next(plan);
    this.#noteFront(step?.key ?? null);
    // One that failed begins again when the user says so.
    if (step && !step.isYours && (step.state === 'waiting' || step.state === 'stopped')) this.#begin(plan, step);
    this.#screen?.follow();
  }

  /** Whether a step is at the mouse and the keyboard, or was paused there. */
  isAtScreen(): boolean {
    return (this.#screen?.key ?? null) !== null;
  }

  #noteFront(key: string | null): void {
    if (key !== this.#front.key) this.#front = { key, since: Date.now() };
  }

  /** Whether it is the step to do now, and the user's. */
  isYours(plan: PlanView, stepId: string): boolean {
    const step = this.#next(plan);
    return step?.id === stepId && step.isYours;
  }

  /** The step to do now, where the user asked to be guided; null for any other plan, and in a pause. */
  guided(): Guided | null {
    const plan = this.#deps.plans.current();
    const now = plan?.mode === 'guide' ? this.#next(plan) : null;
    if (!plan || !now) return null;
    const at = plan.content.steps.findIndex(({ id }) => id === now.id);
    const { id, revision, hash, level, content } = plan;
    return { plan: { id, revision, hash }, goal: content.goal, step: present(content.steps[at], 'a step of the plan'), key: now.key, place: at + 1, since: this.#front.since, level };
  }

  /** Why the steps that use the screen are the user's; '' when they need not be. */
  whyNoScreen(): string {
    return this.#screen?.whyNot() ?? NO_SCREEN;
  }

  noteOf(key: string): string {
    return [this.#notes.get(key), this.#screen?.whatLeft(key)].filter(Boolean).join(' ');
  }

  /** The user did this step of the text they see, or says it is done after all. Not one that is behind already, or whose turn has not come. */
  stepDone(exact: Exact, stepId: string): boolean {
    const { plans } = this.#deps;
    const plan = plans.current();
    if (!plan || !isSame(plan, exact)) return false;
    const step = this.#next(plan);
    if (step?.id !== stepId || step.state === 'running') return false;
    this.#notes.delete(step.key);
    plans.finish(plans.begin(plan, stepId), 'done');
    return true;
  }

  /** The same, said: of the step that was in front as it was said, and never of one that failed. */
  stepDoneByVoice(spokenAt: number): SaidDone {
    const plan = this.#deps.plans.current();
    const step = plan && this.#next(plan);
    if (!step || step.state === 'running') return 'none';
    if (step.state === 'failed') return 'failed';
    if (spokenAt < this.#front.since + SPOKEN_WAIT_MS) return 'too-soon';
    this.stepDone(plan, step.id);
    return 'done';
  }

  /** Whether "done", said now, would have the app begin the step after: the one in front is the user's, and that one is not. */
  doneBeginsNext(): boolean {
    const plan = this.#deps.plans.current();
    const step = plan && this.#next(plan);
    if (!step || step.state === 'running' || step.state === 'failed') return false;
    return this.#firstLeft(plan, step.id)?.isYours === false;
  }

  /** The step that failed is begun again: only what did not start, or was closed, is started. */
  tryAgain(): boolean {
    const plan = this.#deps.plans.current();
    const step = plan && this.#next(plan);
    if (!step || step.state !== 'failed' || step.isYours) return false;
    this.#begin(plan, step);
    return true;
  }

  /** The step to do now, while the plan is being carried out. */
  #next(plan: PlanView): StepNow | null {
    // With all of them done it is no longer approved, but done.
    return plan.state === 'approved' ? this.#firstLeft(plan) : null;
  }

  /** The first step that is not done, but for this one. */
  #firstLeft(plan: PlanView, except?: string): StepNow | null {
    const at = plan.steps.findIndex(({ id, state }) => state !== 'done' && id !== except);
    if (at < 0) return null;
    const step = present(plan.content.steps[at], 'a step of the plan');
    return { ...present(plan.steps[at], 'the state of a step'), isYours: plan.mode === 'guide' || (step.apps.length ? this.whyNoScreen() !== '' || neverOf(step.apps).length > 0 : !step.sessions.length) };
  }

  #begin(plan: PlanView, { id, key }: { id: string; key: string }): void {
    this.#notes.delete(key);
    this.#stopFollowing();
    const { signal } = this.#ending;
    void this.#carryOut(this.#deps.plans.begin(plan, id), signal);
  }

  #stopFollowing(): void {
    this.#ending.abort();
    this.#ending = new AbortController();
  }

  async #carryOut(step: ApprovedStep, signal: AbortSignal): Promise<void> {
    const { outcome, why } = await this.#endOf(step, signal);
    if (signal.aborted) return;
    if (why) this.#notes.set(step.key, why);
    this.#deps.plans.finish(step, outcome);
  }

  async #endOf(step: ApprovedStep, signal: AbortSignal): Promise<Ended> {
    try {
      const started = await this.#deps.sessions.startThoseOf(step);
      this.#deps.changed();
      const ended = await Promise.all(started.map((session) => this.#untilItEnds(session, signal)));
      if (!ended.every((state) => state === 'idle')) return { outcome: 'failed', why: ENDED };
      const why = step.step.apps.length && !signal.aborted ? await this.#onScreen(step, signal) : '';
      // It waits for the end of a pause by itself: what it says is over is over, also in one.
      return { outcome: why ? 'failed' : 'done', why };
    } catch (err) {
      return this.#notDone(step, this.#wordsOf(err));
    }
  }

  /** What a pause cut short waits as it is: going on begins it again, and what had started stays. */
  #notDone(step: ApprovedStep, why: string): Ended {
    return this.#deps.plans.mayGoOn(step) ? { outcome: 'failed', why } : { outcome: 'stopped', why: '' };
  }

  #onScreen(step: ApprovedStep, signal: AbortSignal): Promise<string> {
    return this.#screen?.carryOut(step, signal) ?? Promise.resolve(NO_SCREEN);
  }

  /** How a session ended its work. One that waits for the user has not. */
  async #untilItEnds({ sessionId }: Started, signal: AbortSignal): Promise<string> {
    let state: string | undefined;
    do {
      if (state) await delay(LOOK_AGAIN_MS, undefined, { signal }).catch(() => {});
      const waited = await this.#deps.live.waitFor([sessionId], { until: 'idle', seconds: HOUR, signal });
      if (!waited) return 'stopped';
      state = waited.done[0]?.state;
    } while (!state || state === 'waiting');
    return state;
  }

  #wordsOf(err: unknown): string {
    if (err instanceof NotStarted) return `${err.message} ${err.why}`.trim();
    if (err instanceof NotSeen) return err.forUser;
    if (err instanceof Refusal || err instanceof ReasoningProblem) return err.message;
    this.#deps.log.error('[voice] a step of a plan failed:', err);
    return WENT_WRONG;
  }
}
