// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a step may do with the screen, and for how long: the user's yes, its
// time, and the pictures of a window that they let be taken (step-run.ts).

import type { WorkChoice } from '../../../shared/src/settings-work';
import type { Hands } from '../hands/hands';
import { NEVER, whyNever } from '../hands/never';
import { quoted } from '../manage/confirm-text';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import type { SeenWindow, Wanted } from '../screen/eyes';
import type { Asking, Looker } from '../screen/gate';
import { isNamed } from '../screen/names';
import type { Shot } from '../screen/shots';
import { CANCELLED, refuse } from '../session-control-messages';
import { VOICE_NAME } from '../voice/voice-id';
import { overAfter, Time, TURNED_OFF, type Clock } from './limits';
import { needsYes, type ToAllow } from './question';

/** What a control sees with (screen/looks.ts): the window of an app, by its whole name, after the yes `looker` asks for. */
export interface Sights {
  shoot(looker: ControlLooker, app: string, signal: AbortSignal): Promise<Shot>;
}
/** It has a switch of its own in the settings: a session may see nothing while a plan may, and the other way round. */
type ControlLooker = Looker & { isOn: () => boolean };

export type OfWindow = Shot & { window: SeenWindow };

interface PermitDeps {
  plans: Pick<PlanProposals, 'current' | 'mayUseApp'>;
  sights: Sights;
  hands: Pick<Hands, 'whatIs'>;
  /** Asks the user; ends the call without a yes. */
  allow: (asked: ToAllow, signal: AbortSignal) => Promise<void>;
  /** It has the user's yes: from here on it can do something. */
  allowed: () => void;
  isOn: () => boolean;
  clock: Clock;
}

/** `by`: who thinks, from its beginning to its end. */
interface PermitFor {
  step: ApprovedStep;
  by: WorkChoice;
  minutes: number;
}

const NOT_THERE = 'The step needs an app that is not open, or that has another name. Open it, then press Try again.';

/** Ends the call for a window that no plan opens to Axiboard. */
function checkNever(window: Pick<SeenWindow, 'app' | 'title' | 'isOurs' | 'program'>): void {
  const never = whyNever(window);
  if (never) refuse(`Axiboard never uses ${quoted(window.app)}: ${NEVER[never]}`);
}

export class Permit {
  readonly #deps: PermitDeps;
  readonly #of: PermitFor;
  /** The user is being asked. */
  readonly #asking: () => void;
  readonly #time: Time;
  #isAllowed = false;

  constructor(deps: PermitDeps, of: PermitFor, asking: () => void) {
    this.#deps = deps;
    this.#of = of;
    this.#asking = asking;
    this.#time = new Time(deps.clock, of.minutes);
  }

  /** Null until it has the user's yes. */
  get leftMs(): number | null {
    return this.#isAllowed ? this.#time.leftMs() : null;
  }

  timeLeftMs(): number {
    return this.#time.leftMs();
  }

  /** Whether it may still go on, asked again after all that takes time. */
  check(app: string, now: AbortSignal): void {
    if (now.aborted || !this.#deps.plans.mayUseApp(this.#of.step, app)) refuse(CANCELLED);
    if (!this.#deps.isOn()) refuse(TURNED_OFF);
    if (this.#time.leftMs() <= 0) refuse(overAfter(this.#of.minutes));
  }

  async shoot(app: string, now: AbortSignal): Promise<OfWindow> {
    this.check(app, now);
    const shot = await this.#deps.sights.shoot(this.#looker, app, now);
    this.check(app, now);
    const { window } = shot;
    // By its whole name, whoever looked for it.
    if (!window || ![window.app, window.program ?? ''].some((name) => isNamed(name, app))) return refuse(NOT_THERE);
    checkNever(window);
    return { ...shot, window };
  }

  readonly #looker: ControlLooker = {
    id: 'voice:control',
    name: VOICE_NAME,
    acts: true,
    allow: (wanted, asking) => this.#allow(wanted, asking),
    mayStill: () => this.#isAllowed && this.#time.leftMs() > 0,
    takeBack: () => {
      this.#isAllowed = false;
    },
    isOn: () => this.#deps.isOn(),
  };

  async #allow(wanted: Wanted, { signal, code }: Asking): Promise<void> {
    if (wanted.kind !== 'app') return refuse(NOT_THERE);
    checkNever({ app: wanted.app, title: '', isOurs: false });
    const { step, by: who, minutes } = this.#of;
    const asked = { step, who, app: wanted.app, code, isClickOnly: this.#isAllowed || this.#deps.plans.current()?.answers === 'click', minutes, asksEach: this.#deps.hands.whatIs === undefined };
    if (code !== null || (!this.#isAllowed && needsYes(asked))) {
      this.#asking();
      await this.#deps.allow(asked, signal);
    }
    // It ended, or was paused, as the yes came.
    if (signal.aborted) refuse(CANCELLED);
    if (this.#isAllowed) return;
    this.#isAllowed = true;
    this.#time.begin();
    this.#deps.allowed();
  }
}
