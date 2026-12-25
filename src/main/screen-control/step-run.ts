// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One step of an approved plan, done with the mouse and the keyboard: a picture
// of the window, one act proposed for it, the checks, the act, and a new
// picture. An act is for the picture it was proposed for and no other: when the
// window moved, or shows something else where the act goes, there is another
// picture and another proposal. Whoever thinks proposes; that the step may go
// on, that the app is one of its own, the time and the count are looked at
// here, right before the act, and once more by the hands (hands/performer.ts).

import type { WorkChoice } from '../../../shared/src/settings-work';
import { present } from '../../common/present';
import type { ControlDoing, ControlNow, ControlPause } from '../../common/ipc/screen-control-api';
import type { ActName } from '../hands/acts';
import type { Hands } from '../hands/hands';
import { NEVER, whyNever, type Never } from '../hands/never';
import type { Done, On, Why } from '../hands/performer';
import { quoted } from '../manage/confirm-text';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import type { Thinker } from '../reasoning/thinker';
import type { Point } from '../screen/coordinates';
import type { SeenWindow, Wanted } from '../screen/eyes';
import type { Asking, Looker } from '../screen/gate';
import { isNamed } from '../screen/names';
import type { Shot } from '../screen/shots';
import { CANCELLED, refuse } from '../session-control-messages';
import type { OnScreen } from '../voice/voice-changes';
import { VOICE_NAME } from '../voice/voice-id';
import type { Caution, Meant } from './caution';
import { Going } from './going';
import { Count, overAfter, Time, TURNED_OFF, type Clock } from './limits';
import { cut, type Next } from './next-act';
import { askNext } from './proposal';
import { needsYes, type ToAllow } from './question';
import { isStill, isWhatWasAsked, placesOf, shownOf, type Asked } from './same-place';
import { inFront, thingsAt } from './where';

/** What a control sees with (screen/looks.ts): the window of an app, by its whole name, after the yes `looker` asks for. */
export interface Sights { shoot(looker: ControlLooker, app: string, signal: AbortSignal): Promise<Shot> }
/** It has a switch of its own in the settings: a session may see nothing while a plan may, and the other way round. */
export type ControlLooker = Looker & { isOn: () => boolean };

/** The frame that says what is being done: without it in sight nothing is. */
export interface Sign {
  isSeen(): Promise<boolean>;
  /** It leaves these places of the screen free, for a click under it. */
  makeRoom(places: readonly Point[]): void;
}

export interface RunDeps {
  plans: Pick<PlanProposals, 'current' | 'mayGoOn' | 'mayUseApp'>;
  sights: Sights;
  hands: Hands;
  sign: Sign;
  thinker: Pick<Thinker, 'ask'>;
  /** Asks the user; ends the call without a yes. */
  allow: (asked: ToAllow, signal: AbortSignal) => Promise<void>;
  isOn: () => boolean;
  record: (step: ApprovedStep, done: OnScreen) => void;
  pause: (why: ControlPause) => void;
  /** What there is to say of it is another. */
  changed: () => void;
  /** It has the user's yes: from here on it can do something. */
  allowed: () => void;
  clock: Clock;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

/** Nobody at the mouse and the keyboard for so long: whoever clicked "Allow" still has a hand on it. */
export const QUIET_MS = 1500;
const LOOK_AGAIN_MS = 100;
/** Longer than this they are working at something, and it is a pause. */
const MOST_UNQUIET_MS = 20_000;
const WAIT_MS = 1500;
/** A click this soon after the question was on its way to something else. */
export const READ_MS = 600;

const NOT_THERE = 'Another app of the plan is needed, or none has this name.';
const PASSWORD = 'It came to a field for a password, and Axiboard never touches one. Do that part yourself, then press Try again, or Done if nothing is left.';
const GONE = 'What moves the mouse and the keyboard has ended in the middle of something, so it stopped. Look at what was done before you press Try again.';
const MAYBE = 'interrupted, and some of it may be done already: look for it in the picture before anything else, and do not do it twice';
const IN_THE_WAY = 'not done: another window was in the way';
const BEFORE = 'not done: it was stopped before it began';
const NOT_BEGUN: Readonly<Record<Why, string>> = { user: BEFORE, stopped: BEFORE, never: BEFORE, other: IN_THE_WAY, failed: IN_THE_WAY, caps: 'not done: Caps Lock was on' };
const LOG_AS: Readonly<Record<ActName, OnScreen['action']>> = { click: 'click', 'double-click': 'click', 'right-click': 'click', drag: 'drag', scroll: 'scroll', type: 'type', keys: 'keys' };

const named = (target: string): string => target && `: ${quoted(cut(target))}`;
const whatOf = ({ name, target }: Pick<Meant, 'name' | 'target'>): string => `${name} ${quoted(cut(target))}`;

type Proposed = Extract<Next, { is: 'act' }>;
type OfWindow = Shot & { window: SeenWindow };
interface RunOf { step: ApprovedStep; who: WorkChoice; ends: AbortSignal; caution: Caution; minutes: number }

export class StepRun {
  readonly #deps: RunDeps;
  readonly #step: ApprovedStep;
  readonly #who: WorkChoice;
  readonly #ends: AbortSignal;
  readonly #going: Going;
  readonly #minutes: number;
  readonly #time: Time;
  readonly #count = new Count();
  readonly #caution: Caution;
  /** The programs the hands were let at, by the names of the system; none in a pause. */
  readonly #held = new Set<string>();
  #isAllowed = false;
  #app: string;
  /** What waits for the user's click, or has it. */
  #asked: Asked | null = null;
  #touchedAt = 0;
  doing: ControlDoing = 'looking';
  act: { name: ActName; target: string } | null = null;
  /** The pictures that left the computer. */
  pictures = 0;
  /** The act that was begun last, until the hands say what came of it. */
  acting: Promise<unknown> = Promise.resolve();

  constructor(deps: RunDeps, { step, who, ends, caution, minutes }: RunOf) {
    this.#deps = deps;
    this.#caution = caution;
    this.#step = step;
    this.#who = who;
    this.#ends = ends;
    this.#app = present(step.step.apps[0], 'an app of the step');
    this.#going = new Going(ends, () => deps.plans.mayGoOn(step));
    this.#minutes = minutes;
    this.#time = new Time(deps.clock, minutes);
  }

  get step(): ApprovedStep { return this.#step; }
  get app(): string { return this.#app; }
  get who(): WorkChoice { return this.#who; }
  /** Null until it has the user's yes. */
  get leftMs(): number | null { return this.#isAllowed ? this.#time.leftMs() : null; }

  /** The hands are at the mouse. */
  get isHolding(): boolean { return this.#held.size > 0; }

  /** What it would do if the user said yes. */
  get asks(): ControlNow['asks'] { return this.#asked && shownOf(this.#asked.meant); }

  /** The user's click on that. It is for this act alone, on the same thing, and goes with the next pause. */
  sayYes(): boolean {
    const asked = this.#asked;
    if (!asked || asked.isYes || this.#deps.clock.steady() - asked.at < READ_MS) return false;
    asked.isYes = true;
    this.#caution.note(whatOf(asked.meant), 'not done yet: the person was asked about it and said yes, so do it now');
    return true;
  }

  /** The plan was paused, or goes on. What was begun before a pause ends with it. */
  follow(): void {
    const mayGoOn = this.#deps.plans.mayGoOn(this.#step);
    if (mayGoOn && this.#asked?.isYes === false) this.#caution.note(whatOf(this.#asked.meant), 'not done: the person was asked about it and did not say yes');
    // The question goes with its pause, and a yes with the next one.
    if (this.#asked?.isYes !== mayGoOn) this.#asked = null;
    this.#going.follow();
    if (!mayGoOn) this.letGo();
  }

  /** Nothing is down any more, nobody is watched, and what was true a moment ago may not be. */
  letGo(): void {
    this.#caution.forget();
    this.#held.clear();
    this.#deps.hands.stop();
    this.#deps.hands.end();
  }

  /** Somebody is at the mouse or the keyboard. As it begins it is waited for, and then it is a pause. */
  touched(): void {
    this.#touchedAt = this.#deps.clock.steady();
    if (this.#held.size > 0 && this.doing !== 'waiting') this.#deps.pause('user');
  }

  /** '' once the step is done, or why it is not. */
  async carryOut(): Promise<string> {
    for (;;) {
      const now = await this.#going.next();
      const end = await this.#turn(now).catch((err: unknown) => {
        // A pause ended it: it begins again with a new picture.
        if (now.aborted && !this.#ends.aborted) return null;
        throw err;
      });
      if (end !== null) return end;
    }
  }

  // --- One turn: a picture, a proposal, an act ---

  /** Null when it goes on. */
  async #turn(now: AbortSignal): Promise<string | null> {
    this.#tell('looking');
    const shot = await this.#see(now);
    this.#tell('thinking');
    const next = await this.#think(shot, now);
    this.#check(now);
    if (next.is === 'act') return this.#do(next, shot, now);
    this.#asked = null;
    return next.is === 'done' ? '' : this.#otherwise(next, now);
  }

  async #otherwise(next: Exclude<Next, { is: 'done' | 'act' }>, now: AbortSignal): Promise<string | null> {
    if (next.is === 'not-found') return `It did not find what comes next in ${quoted(this.#app)}${named(next.target)}. It never guesses: do that part yourself, then press Try again, or Done if nothing is left.`;
    if (next.is === 'other-app') return `The step needs an app that the plan does not name${named(next.target)}. Change the plan to add it, or do it yourself.`;
    const why = this.#count.whyNot(next);
    if (why) return why;
    this.#caution.forget();
    if (next.is === 'go-to') {
      this.#app = next.app;
      this.#caution.note(`go to ${quoted(next.app)}`, 'done');
    } else await this.#deps.sleep(WAIT_MS, now);
    return null;
  }

  async #do({ name, act, target }: Proposed, shot: Shot, now: AbortSignal): Promise<string | null> {
    const why = this.#count.whyNot(act);
    if (why) return why;
    const asked = this.#asked;
    this.#asked = null;
    this.#deps.sign.makeRoom(placesOf(act));
    // The window it was proposed for, as it was: whoever thinks took a while.
    const again = await this.#shoot(now);
    const said = whatOf({ name, target });
    if (!isStill(shot, again, act)) return this.#missed(said, 'not done: the window had changed meanwhile');
    const { hands, sleep } = this.#deps;
    const on = await inFront(hands, act, again.window, ms => sleep(ms, now));
    this.#check(now);
    if (!on) return this.#missed(said, IN_THE_WAY);
    const meant = { name, act, target, things: await thingsAt(hands, act) };
    if (meant.things.some(({ isPassword }) => isPassword)) return PASSWORD;
    if (!this.#caution.mayPaste(meant, this.#app)) return this.#missed(said, 'not done: nothing was copied in this app right before, and what the person copied is theirs');
    if (this.#caution.asks(meant, this.#step.step.marks) && !(asked && isWhatWasAsked(asked, meant, again))) return this.#ask(meant, again);
    await this.#checkSign(now);
    return this.#perform(meant, on, now);
  }

  /** It waits for a click on what it is about to do. */
  #ask(meant: Meant, shot: Shot): null {
    this.#asked = { meant, shot, at: this.#deps.clock.steady(), isYes: false };
    this.#deps.pause('sure');
    return null;
  }

  async #perform(meant: Meant, on: On, now: AbortSignal): Promise<string | null> {
    this.act = { name: meant.name, target: cut(meant.target) };
    this.#tell('acting');
    // Hands that fail are gone, and nobody can say how far they came.
    const acting = this.#deps.hands.act(meant.act, on).catch(() => null);
    this.acting = acting;
    const done = await acting;
    this.#deps.record(this.#step, { action: LOG_AS[meant.name], app: this.#app, outcome: outcomeOf(done) });
    if (done?.done) {
      this.#count.done();
      this.#caution.note(whatOf(meant), 'done');
      this.#caution.done(meant, this.#app);
      if (now.aborted) this.#caution.forget();
      return null;
    }
    return this.#cutShort(meant, done);
  }

  #cutShort(meant: Meant, done: Exclude<Done, { done: true }> | null): string | null {
    this.#noteCut(meant, done);
    if (!done) return GONE;
    if (done.why === 'never') return cameInTheWay(done.app ?? this.#app, done.never);
    if (done.why === 'other' || done.why === 'failed') return this.#missedTooOften();
    // The pause or the stop that ended it otherwise is known already.
    if (done.why !== 'stopped') this.#deps.pause(done.why);
    return null;
  }

  /** Of what was begun nobody knows how far it came; of what was not, it is known that nothing was done. */
  #noteCut(meant: Meant, done: Exclude<Done, { done: true }> | null): void {
    const isBegun = done?.did !== 0;
    if (isBegun) this.#caution.cutShort(meant);
    else this.#caution.forget();
    this.#caution.note(whatOf(meant), isBegun ? MAYBE : NOT_BEGUN[done.why]);
  }

  #missed(what: string, how: string): string | null {
    this.#caution.note(what, how);
    return this.#missedTooOften();
  }

  #missedTooOften(): string | null {
    return this.#count.missed() ? `It could not go on in ${quoted(this.#app)}: the window changes too often, or another one is in the way.` : null;
  }

  // --- Seeing ---

  /** The first picture after a yes, or after a pause, is taken again once nobody is at the mouse. */
  async #see(now: AbortSignal): Promise<OfWindow> {
    const shot = await this.#shoot(now);
    const { app } = shot.window;
    if (this.#held.has(app)) return shot;
    this.#held.add(app);
    this.#tell('waiting');
    this.#touchedAt = this.#deps.clock.steady();
    await this.#deps.hands.begin({ apps: [...this.#held], seconds: Math.floor(this.#time.leftMs() / 1000) });
    this.#deps.record(this.#step, { action: 'look', app: this.#app, outcome: 'done' });
    await this.#untilQuiet(now);
    this.#tell('looking');
    return this.#shoot(now);
  }

  async #shoot(now: AbortSignal): Promise<OfWindow> {
    this.#check(now);
    const shot = await this.#deps.sights.shoot(this.#looker, this.#app, now);
    this.#check(now);
    const { window } = shot;
    // By its whole name, whoever looked for it.
    if (!window || ![window.app, window.program ?? ''].some(name => isNamed(name, this.#app))) return refuse(NOT_THERE);
    this.#checkNever(window);
    return { ...shot, window };
  }

  async #untilQuiet(now: AbortSignal): Promise<void> {
    const since = this.#deps.clock.steady();
    while (this.#deps.clock.steady() - this.#touchedAt < QUIET_MS) {
      if (this.#deps.clock.steady() - since > MOST_UNQUIET_MS) this.#deps.pause('user');
      this.#check(now);
      await this.#deps.sleep(LOOK_AGAIN_MS, now);
    }
  }

  readonly #looker: ControlLooker = {
    id: 'voice:control', name: VOICE_NAME,
    allow: (wanted, asking) => this.#allow(wanted, asking),
    mayStill: () => this.#isAllowed && this.#time.leftMs() > 0,
    takeBack: () => { this.#isAllowed = false; },
    isOn: () => this.#deps.isOn(),
  };

  async #allow(wanted: Wanted, { signal, code }: Asking): Promise<void> {
    if (wanted.kind !== 'app') return refuse(NOT_THERE);
    this.#checkNever({ app: wanted.app, title: '', isOurs: false });
    const asked = { step: this.#step, who: this.#who, app: wanted.app, code, isClickOnly: this.#isAllowed || this.#deps.plans.current()?.answers === 'click', minutes: this.#minutes };
    if (code !== null || (!this.#isAllowed && needsYes(asked))) {
      this.#tell('asking');
      await this.#deps.allow(asked, signal);
    }
    if (this.#isAllowed) return;
    this.#isAllowed = true;
    this.#time.begin();
    this.#deps.allowed();
  }

  // --- Thinking ---

  #think(shot: Shot, now: AbortSignal): Promise<Next> {
    const { plans, thinker } = this.#deps;
    const asked = { goal: present(plans.current(), 'the plan').content.goal, step: this.#step.step, app: this.#app, before: this.#caution.before };
    return askNext(shot, asked, { thinker, who: this.#who, signal: now, sent: () => { if (this.#who.provider !== 'local') this.pictures += 1; } });
  }

  // --- The checks ---

  /** Whether it may still go on, asked again after all that takes time. */
  #check(now: AbortSignal): void {
    if (now.aborted || !this.#deps.plans.mayUseApp(this.#step, this.#app)) refuse(CANCELLED);
    if (!this.#deps.isOn()) refuse(TURNED_OFF);
    if (this.#time.leftMs() <= 0) refuse(overAfter(this.#minutes));
  }

  #checkNever(window: Pick<SeenWindow, 'app' | 'title' | 'isOurs' | 'program'>): void {
    const never = whyNever(window);
    if (never) refuse(`Axiboard never uses ${quoted(window.app)}: ${NEVER[never]}`);
  }

  async #checkSign(now: AbortSignal): Promise<void> {
    if (!(await this.#deps.sign.isSeen())) this.#deps.pause('unseen');
    this.#check(now);
  }

  #tell(doing: ControlDoing): void {
    this.doing = doing;
    this.#deps.changed();
  }
}

const cameInTheWay = (app: string, never: Never | undefined): string => `${quoted(app)} came in the way, and Axiboard never uses it. ${never ? NEVER[never] : ''}`.trim();

function outcomeOf(done: Done | null): OnScreen['outcome'] {
  if (done?.done) return 'done';
  return done?.why === 'user' || done?.why === 'stopped' ? 'stopped' : 'failed';
}
