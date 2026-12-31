// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse and the keyboard for a step of an approved plan: whether they can
// be used here, one step at a time, what stops them, and what there is to say
// of it. A pause of the control is a pause of the plan: it has one state, for
// the board, for the frame, for what is said and for a paired phone.

import { providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import type { ControlNow, ControlPause } from '../../common/ipc/screen-control-api';
import type { Hands } from '../hands/hands';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import { whyNoPictures } from '../reasoning/pictures';
import type { ScreenWork } from '../reasoning/plan-work';
import { CANCELLED, Refusal, refuse } from '../session-control-messages';
import { Caution } from './caution';
import { LOOKING_OFF, notTheirs, overAfter, TURNED_OFF } from './limits';
import { StepRun, type RunDeps } from './step-run';

export interface StepControlDeps extends Omit<RunDeps, 'hands' | 'plans' | 'pause'> {
  plans: RunDeps['plans'] & Pick<PlanProposals, 'pause' | 'resume'>;
  /** Null where nothing can move the mouse. */
  hands: Hands | null;
  /** Why the screen is not left to them, for the user; '' when it is. */
  whyNotTo: (who: WorkChoice) => string;
  /** How long a yes holds here. */
  minutes: () => Promise<number>;
  /** One begins or is over. */
  running: () => void;
}

const CHOOSE = 'For steps that use the screen choose Claude Code, in Settings › CLIs & sessions.';
const OFF = 'Using the mouse and the keyboard is turned off. You can turn it on in Settings › Features › Screen.';
const NO_HANDS = 'Axiboard cannot use the mouse and the keyboard on this system.';
const BUSY = 'Another step is using the mouse and the keyboard. Press Try again when it is done.';
const AGAIN = 'the person had it stop there, and may have done something themselves since: look before anything else';
const takenBack = (provider: string): string => `You no longer allow ${providerLabel(provider)}, so it gets no more pictures. Try again asks you for a new yes.`;
/** How often the time and the frame are looked at. */
const WATCH_MS = 500;

export class StepControl implements ScreenWork {
  readonly #deps: StepControlDeps;
  #run: StepRun | null = null;
  /** Ends the step there is, with why, whatever does not answer meanwhile. */
  #finish: (why: string) => void = () => {};
  /** An act that a stop cut short, until the hands say how far it came. */
  #acting: Promise<unknown> = Promise.resolve();
  #why: ControlPause | null = null;
  #isLooking = false;
  /** What the last step has done, for when it is tried again. */
  #done: { key: string; caution: Caution } | null = null;
  /** The pictures that left the computer, by the key of their step and by whom they went to. */
  readonly #left = new Map<string, Map<string, number>>();

  constructor(deps: StepControlDeps) {
    this.#deps = deps;
  }

  /** Why a step cannot use the screen now, for the user to know before they say yes; '' when it can. */
  whyNot(): string {
    const { hands, isOn, who, whyNotTo } = this.#deps;
    if (!hands) return NO_HANDS;
    return isOn() ? whyNotTo(who()) || whyNoPictures(who(), CHOOSE) : OFF;
  }

  async carryOut(step: ApprovedStep, ends: AbortSignal): Promise<string> {
    const { hands, who, changed, running } = this.#deps;
    const minutes = await this.#deps.minutes();
    await this.#acting;
    if (ends.aborted) refuse(CANCELLED);
    const why = this.#run ? BUSY : this.whyNot();
    if (why || !hands) return why;
    const over = new AbortController();
    const run = new StepRun(
      {
        ...this.#deps,
        hands,
        pause: (paused) => {
          this.pause(paused);
        },
      },
      { step, by: who(), ends: AbortSignal.any([ends, over.signal]), caution: this.#cautionFor(step.key), minutes },
    );
    this.#run = run;
    const ended = this.#ending(ends, over);
    // It may have been paused meanwhile.
    this.#why = this.#deps.plans.mayGoOn(step) ? null : 'asked';
    running();
    const watch = setInterval(() => {
      void this.#look(run, minutes);
    }, WATCH_MS);
    watch.unref();
    try {
      return await Promise.race([ended, run.carryOut()]);
    } finally {
      clearInterval(watch);
      run.letGo();
      this.#run = null;
      this.#acting = run.acting;
      this.#count(run);
      running();
      changed();
    }
  }

  /** Why the step there is now is ended from here; fails when whoever asked for it ends it. */
  #ending(ends: AbortSignal, over: AbortController): Promise<string> {
    return new Promise<string>((end, fail) => {
      this.#finish = (why) => {
        end(why);
        over.abort();
      };
      ends.addEventListener(
        'abort',
        () => {
          fail(new Refusal(CANCELLED));
        },
        { once: true },
      );
    });
  }

  /** How many pictures left the computer for a step, and to whom: '' for none. */
  whatLeft(key: string): string {
    return [...(this.#left.get(key) ?? [])].map(([to, count]) => `${count} ${count === 1 ? 'picture' : 'pictures'} of the window went to ${to}.`).join(' ');
  }

  #count({ step: { key }, who: { provider }, pictures }: StepRun): void {
    if (!pictures) return;
    const left = this.#left.get(key) ?? new Map<string, number>();
    const to = providerLabel(provider);
    this.#left.set(key, left.set(to, (left.get(to) ?? 0) + pictures));
  }

  /** The plan changed: it was paused, or goes on. */
  follow(): void {
    const run = this.#run;
    if (!run) return;
    if (this.#deps.plans.mayGoOn(run.step)) this.#why = null;
    else this.#why ??= 'asked';
    run.follow();
    this.#deps.changed();
  }

  /** Nothing is done until the user says to go on. Turned off, it is over. */
  pause(why: ControlPause): void {
    if (this.#run && !this.#deps.isOn()) this.#finish(TURNED_OFF);
    if (!this.#run || this.#why) return;
    this.#why = why;
    this.#deps.plans.pause();
  }

  /** A switch it is under was turned off: it is over, and turning it on again brings nothing back. */
  turnedOff(): void {
    if (this.#run) this.#finish(this.#deps.isOn() ? LOOKING_OFF : TURNED_OFF);
  }

  /** The user took back their yes to whoever looks at the pictures. */
  disallowed(provider: string): void {
    if (this.#run?.who.provider === provider) this.#finish(takenBack(provider));
  }

  /** The user's click on what it asks about. */
  doIt(): void {
    if (this.#why === 'sure' && this.#run?.sayYes()) this.#deps.plans.resume();
  }

  /** Somebody is at the mouse or the keyboard. */
  touched(): void {
    this.#run?.touched();
  }

  now(): ControlNow | null {
    const run = this.#run;
    if (!run) return null;
    const {
      step: { place, step },
      app,
      doing,
      act,
      asks,
      leftMs,
      pictures,
      who,
    } = run;
    return {
      app,
      place,
      text: step.text,
      doing: this.#why ? 'paused' : doing,
      why: this.#why,
      act,
      asks: this.#why === 'sure' ? asks : null,
      leftMs,
      sent: who.provider === 'local' ? null : { to: providerLabel(who.provider), pictures },
    };
  }

  /** The key of the step that uses the screen now; null when none does. */
  get key(): string | null {
    return this.#run?.step.key ?? null;
  }

  #cautionFor(key: string): Caution {
    if (this.#done?.key === key) this.#done.caution.note('a new try', AGAIN);
    else this.#done = { key, caution: new Caution() };
    return this.#done.caution;
  }

  /** The switch, the time, who thinks, and whether the user still sees the frame: as long as the hands are at the mouse, and not in the middle of an act, which they end first. */
  async #look(run: StepRun, minutes: number): Promise<void> {
    if (!this.#deps.isOn()) this.#finish(TURNED_OFF);
    else if (run.leftMs === 0) this.#finish(overAfter(minutes));
    else if (this.#deps.who().provider !== run.who.provider) this.#finish(notTheirs(run.who.provider));
    this.#deps.changed();
    if (this.#isLooking || !run.isHolding || run.doing === 'acting') return;
    this.#isLooking = true;
    const isSeen = await this.#deps.sign.isSeen().catch(() => false);
    this.#isLooking = false;
    if (!isSeen && this.#run === run) this.pause('unseen');
  }
}
