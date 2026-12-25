// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One step of an approved plan, done with the mouse and the keyboard: a picture
// of the window, one act proposed for it, the checks, the act, and a new
// picture. An act is for the picture it was proposed for and no other: when the
// window moved, or shows something else where the act goes, there is another
// picture and another proposal. What waits for the user's click is done as it
// was shown, once they said yes, or not at all: whoever thinks has no part in it
// any more. Whoever thinks proposes; that the step may go
// on, that the app is one of its own, the time and the count are looked at
// here, right before the act, and once more by the hands (hands/performer.ts).

import type { WorkChoice } from '../../../shared/src/settings-work';
import { present } from '../../common/present';
import type { ControlDoing, ControlNow, ControlPause } from '../../common/ipc/screen-control-api';
import type { ActName } from '../hands/acts';
import type { Hands } from '../hands/hands';
import { NEVER, whyNever, type Never } from '../hands/never';
import type { Done, On, Why } from '../hands/performer';
import { inQuotes, quoted } from '../manage/confirm-text';
import type { ApprovedStep, PlanProposals } from '../manage/plan-proposals';
import type { Thinker } from '../reasoning/thinker';
import type { Point } from '../screen/coordinates';
import type { SeenWindow, Wanted } from '../screen/eyes';
import type { Asking, Looker } from '../screen/gate';
import { isNamed } from '../screen/names';
import { NotSeen } from '../screen/not-seen';
import type { Shot } from '../screen/shots';
import { CANCELLED, Refusal, refuse } from '../session-control-messages';
import type { OnScreen } from '../voice/voice-changes';
import { VOICE_NAME } from '../voice/voice-id';
import { isCopying, isPasting, type Caution, type Meant } from './caution';
import { Clipboard } from './clipboard';
import { Going } from './going';
import { notTheirs, overAfter, Time, TURNED_OFF, type Clock } from './limits';
import { cut, type Next } from './next-act';
import { Pending, type Asked } from './pending';
import { askNext } from './proposal';
import { Quiet } from './quiet';
import { needsYes, type ToAllow } from './question';
import { asShown, isStill, placesOf } from './same-place';
import { SoFar } from './so-far';
import { inFront, thingsAt, type Front, type InFront } from './where';
import type { Proposed } from './writing';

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
  /** Who thinks, as the user chose, and may have changed since. */
  who: () => WorkChoice;
  /** Asks the user; ends the call without a yes. */
  allow: (asked: ToAllow, signal: AbortSignal) => Promise<void>;
  isOn: () => boolean;
  /** Whether the user lets it do with no click also what it would wait for. */
  mayPressAll: () => boolean;
  isShortcut: Front['isShortcut'];
  record: (step: ApprovedStep, done: OnScreen) => void;
  pause: (why: ControlPause) => void;
  /** What there is to say of it is another. */
  changed: () => void;
  /** It has the user's yes: from here on it can do something. */
  allowed: () => void;
  clock: Clock;
  sleep: (ms: number, signal: AbortSignal) => Promise<void>;
}

const WAIT_MS = 1500;
/** A window shows what was done in it a moment later: a picture taken at once lacks the last letter of a text. */
const SHOWS_MS = 300;
/** Between two looks for what the user was shown. */
const SAME_MS = 150;

const NOT_THERE = 'The step needs an app that is not open, or that has another name. Open it, then press Try again.';
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_password -- what the user is told, not a password
const PASSWORD = 'There is a field for a password here, and Axiboard never touches those. Do this part yourself, then press Try again, or Done if nothing is left.';
const GONE = 'Something went wrong while Axiboard was using the mouse and the keyboard, so it stopped. Look at what was done before you press Try again.';
const MAYBE = 'interrupted, and some of it may be done already: look for it in the picture before anything else, and do not do it twice';
const IN_THE_WAY = 'not done: another window was in the way';
const CHANGED = 'not done: the window had changed meanwhile';
const CHANGED_SINCE = 'not done: the person said yes to it, but the window had changed by then';
const NOT_OURS = 'not done: only what was copied here right before is pasted, where the system can tell: what the person copied is theirs. Type the text instead';
const NOT_IN_IT: Readonly<Record<NonNullable<InFront['whyNot']>, string>> = {
  address: 'not done: of a window with files only the files are used, not what is above or beside them', keys: 'not done: these keys may not be pressed in this app',
  shortcut: 'not done: these keys are a shortcut of Axiboard itself on this computer, so it never presses them. Use a menu or the mouse instead',
};
const NO_YES = 'not done: the person was asked about it and did not say yes';
const TYPED = `${NO_YES}, as this text was typed there before. When the picture shows it, that is done, and a line under its words is no mistake. To write it anew press "ctrl+a" first`;
const BEFORE = 'not done: it was stopped before it began';
const NOT_BEGUN: Readonly<Record<Why, string>> = {
  user: BEFORE, stopped: BEFORE, never: BEFORE, other: IN_THE_WAY, failed: IN_THE_WAY, caps: 'not done: Caps Lock was on', composing: 'not done: an input method was on',
  silent: 'not done: the app did not say what the keys would go to; it may be busy, so try once more',
};
/** What ends an act and is no sign of the user. */
const NOT_THE_USER = { other: true, failed: true, never: true, silent: true } as const;
const isNotTheUser = (why: Why): why is keyof typeof NOT_THE_USER => Object.hasOwn(NOT_THE_USER, why);
const LOG_AS: Readonly<Record<ActName, OnScreen['action']>> = { click: 'click', 'double-click': 'click', 'right-click': 'click', drag: 'drag', scroll: 'scroll', type: 'type', keys: 'keys' };

const named = (target: string): string => target && `: ${quoted(cut(target))}`;
/** The step cannot go on with what is in this window; '' when it can. */
function whyNotHere(next: Next, app: string): string {
  if (next.is === 'not-found') return `Axiboard did not find what comes next in ${quoted(app)}${named(next.target)}. It never guesses: do this part yourself, then press Try again, or Done if nothing is left.`;
  return next.is === 'other-app' ? `The step needs an app that the plan does not name${named(next.target)}. Change the plan to add it, or do this part yourself.` : '';
}
/** What the system says is where it goes. */
const isSameThere = (one: Meant, other: Meant): boolean => JSON.stringify([one.things, one.inFiles]) === JSON.stringify([other.things, other.inFiles]);
const whatOf = ({ name, target }: Pick<Meant, 'name' | 'target'>): string => `${name} ${quoted(cut(target))}`;

type OfWindow = Shot & { window: SeenWindow };
/** An act right before it is done, or how the turn ends without it. */
type Aimed = { on: On; meant: Meant } | { ends: string | null };
/** `by`: who thinks, from its beginning to its end. */
interface RunOf { step: ApprovedStep; by: WorkChoice; ends: AbortSignal; caution: Caution; minutes: number }

export class StepRun {
  readonly #deps: RunDeps;
  readonly #of: RunOf;
  readonly #going: Going;
  readonly #time: Time;
  readonly #caution: Caution;
  readonly #clipboard: Clipboard;
  readonly #soFar: SoFar;
  /** The programs the hands were let at, by the names of the system; none in a pause. */
  readonly #held = new Set<string>();
  #isAllowed = false;
  #app: string;
  readonly #pending = new Pending();
  readonly #quiet: Quiet;
  doing: ControlDoing = 'looking';
  act: { name: ActName; target: string } | null = null;
  /** The pictures that left the computer. */
  pictures = 0;
  /** The act that was begun last, until the hands say what came of it. */
  acting: Promise<unknown> = Promise.resolve();

  constructor(deps: RunDeps, of: RunOf) {
    this.#deps = deps;
    this.#of = of;
    this.#caution = of.caution;
    this.#app = present(of.step.step.apps[0], 'an app of the step');
    this.#going = new Going(of.ends, () => deps.plans.mayGoOn(of.step));
    this.#time = new Time(deps.clock, of.minutes);
    this.#soFar = new SoFar(of.caution);
    this.#clipboard = new Clipboard(deps.hands, deps.sleep);
    this.#quiet = new Quiet(deps.clock.steady);
  }

  get step(): ApprovedStep { return this.#of.step; }
  get app(): string { return this.#app; }
  get who(): WorkChoice { return this.#of.by; }
  /** Null until it has the user's yes. */
  get leftMs(): number | null { return this.#isAllowed ? this.#time.leftMs() : null; }

  /** The hands are at the mouse. */
  get isHolding(): boolean { return this.#held.size > 0; }

  /** What it would do if the user said yes. */
  get asks(): ControlNow['asks'] { return this.#pending.shown; }

  /** The user's click on that. It is for this act alone, as they saw it, and goes with the next pause. */
  sayYes(): boolean { return this.#pending.sayYes(this.#deps.clock.steady()); }

  /** The plan was paused, or goes on. What was begun before a pause ends with it. */
  follow(): void {
    const mayGoOn = this.#deps.plans.mayGoOn(this.step);
    const skipped = this.#pending.follow(mayGoOn);
    if (skipped) this.#caution.note(whatOf(skipped.meant), skipped.shown.text && skipped.shown.warns.includes('again') ? TYPED : NO_YES);
    this.#going.follow();
    if (!mayGoOn) this.letGo();
  }

  /** Nothing is down any more, nobody is watched, and what was true a moment ago may not be. A question of its own is no pause of the user's. */
  letGo(): void {
    this.#forget();
    if (!this.asks) this.#soFar.paused();
    this.#held.clear();
    this.#deps.hands.stop();
    this.#deps.hands.end();
  }

  /** Somebody is at the mouse or the keyboard. As it begins it is waited for, and then it is a pause. */
  touched(): void {
    this.#quiet.touched();
    if (this.#held.size > 0 && this.doing !== 'waiting') this.#deps.pause('user');
  }

  /** '' once the step is done, or why it is not. */
  async carryOut(): Promise<string> {
    for (;;) {
      const now = await this.#going.next();
      const end = await this.#turn(now).catch((err: unknown) => {
        // A pause ended it: it begins again with a new picture.
        if (now.aborted && !this.#of.ends.aborted) return null;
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
    this.#soFar.see(shot);
    const asked = this.#pending.take();
    if (asked) return this.#doAsked(asked, shot, now);
    const next = this.#soFar.writing.take() ?? await this.#think(shot, now);
    this.#check(now);
    if (next.is === 'act') return this.#do(this.#soFar.writing.first(next, shot.window.id), shot, now);
    return next.is === 'done' ? '' : this.#otherwise(next, shot, now);
  }

  async #otherwise(next: Exclude<Next, { is: 'done' | 'act' }>, shot: Shot, now: AbortSignal): Promise<string | null> {
    const why = whyNotHere(next, this.#app) || this.#soFar.count.whyNot();
    if (why) return why;
    this.#clipboard.forget();
    if (!this.#soFar.mayWait(next, shot)) this.#deps.pause('still');
    else if (next.is === 'go-to') {
      this.#app = next.app;
      this.#caution.note(`go to ${quoted(next.app)}`, 'done');
    } else await this.#deps.sleep(WAIT_MS, now);
    return null;
  }

  async #do(proposed: Proposed, shot: Shot, now: AbortSignal): Promise<string | null> {
    const { act } = proposed;
    const why = this.#soFar.count.whyNot();
    if (why) return why;
    this.#deps.sign.makeRoom(placesOf(act));
    // The window it was proposed for, as it was: whoever thinks took a while.
    const again = await this.#shoot(now);
    if (!isStill(shot, again, act)) return this.#missed(whatOf(proposed), CHANGED);
    const aimed = await this.#aim(proposed, again.window, now);
    if ('ends' in aimed) return aimed.ends;
    const doubt = this.#deps.mayPressAll() ? null : this.#soFar.asks(aimed.meant, this.step.step.marks);
    if (doubt) {
      // It waits for a click on what it is about to do.
      this.#pending.ask({ meant: aimed.meant, shot: again }, doubt, this.#deps.clock.steady());
      this.#deps.pause('sure');
      return null;
    }
    await this.#checkSign(now);
    return this.#perform(aimed, again, now);
  }

  /** What the user said yes to, just as they saw it. When it does not come to look so again, that yes is over, and it all begins anew. */
  async #doAsked({ meant, shot }: Asked, first: OfWindow, now: AbortSignal): Promise<string | null> {
    this.#deps.sign.makeRoom(placesOf(meant.act));
    const same = await asShown(shot, meant.act, { first, again: () => this.#deps.sleep(SAME_MS, now).then(() => this.#shoot(now)) });
    if (!same) return this.#missed(whatOf(meant), CHANGED_SINCE);
    const aimed = await this.#aim(meant, same.window, now);
    if ('ends' in aimed) return aimed.ends;
    if (!isSameThere(aimed.meant, meant)) return this.#missed(whatOf(meant), CHANGED_SINCE);
    await this.#checkSign(now);
    return this.#perform(aimed, same, now);
  }

  /** What the system says is where it goes, right before it. */
  async #aim(proposed: Omit<Meant, 'things' | 'inFiles' | 'window'>, window: SeenWindow, now: AbortSignal): Promise<Aimed> {
    const { hands, sleep } = this.#deps;
    const said = whatOf(proposed);
    const there = await inFront(this.#deps, proposed.act, window, ms => sleep(ms, now));
    this.#check(now);
    if (!there || there.whyNot) return { ends: this.#missed(said, there?.whyNot ? NOT_IN_IT[there.whyNot] : IN_THE_WAY) };
    const meant = { ...proposed, things: await thingsAt(hands, proposed.act), inFiles: there.inFiles, window };
    if (meant.things.some(thing => thing?.isPassword)) return { ends: PASSWORD };
    if (isPasting(meant) && !await this.#clipboard.isOurs(this.#app)) return { ends: this.#missed(said, NOT_OURS) };
    return { on: there.on, meant };
  }

  /** `before`: the window right before it. */
  async #perform({ meant, on }: { meant: Meant; on: On }, before: Shot, now: AbortSignal): Promise<string | null> {
    this.act = { name: meant.name, target: inQuotes(meant.target) };
    this.#tell('acting');
    const copied = isCopying(meant) ? await this.#clipboard.count() : null;
    this.#check(now);
    // Hands that fail are gone, and nobody can say how far they came.
    let why = GONE;
    const acting = this.#deps.hands.act(meant.act, on).catch((err: unknown) => { why = whyGone(err); return null; });
    this.acting = acting;
    const done = await acting;
    this.#deps.record(this.step, { action: LOG_AS[meant.name], app: this.#app, outcome: outcomeOf(done) });
    if (done?.done) {
      this.#caution.note(whatOf(meant), 'done');
      this.#soFar.done(meant, before);
      if (now.aborted) this.#forget();
      else if (isCopying(meant)) await this.#clipboard.copied(this.#app, copied, now);
      await this.#deps.sleep(SHOWS_MS, now);
      return null;
    }
    this.#noteCut(meant, done);
    return done ? this.#cutShort(done) : why;
  }

  #cutShort(done: Exclude<Done, { done: true }>): string | null {
    if (done.why === 'never' && done.never !== 'address') return cameInTheWay(done.app ?? this.#app, done.never);
    if (isNotTheUser(done.why)) return this.#missedTooOften();
    // The pause or the stop that ended it otherwise is known already.
    if (done.why !== 'stopped') this.#deps.pause(done.why);
    return null;
  }

  /** Of what was begun nobody knows how far it came; of what was not, it is known that nothing was done. */
  #noteCut(meant: Meant, done: Exclude<Done, { done: true }> | null): void {
    const isBegun = done?.did !== 0;
    this.#forget();
    if (isBegun) this.#caution.cutShort(meant);
    const notBegun = done?.never === 'address' ? NOT_IN_IT.address : NOT_BEGUN[done?.why ?? 'failed'];
    this.#caution.note(whatOf(meant), isBegun ? MAYBE : notBegun);
  }

  /** Nothing was done, and whatever kept it from being done may have changed what was true right after the last act. */
  #missed(what: string, how: string): string | null {
    this.#forget();
    this.#caution.note(what, how);
    return this.#missedTooOften();
  }

  #forget(): void {
    this.#soFar.forget();
    this.#clipboard.forget();
  }

  #missedTooOften(): string | null {
    return this.#soFar.count.missed() ? `Axiboard could not go on in ${quoted(this.#app)}: the window keeps changing, another one is in the way, or the app does not answer. Press Try again once it is still.` : null;
  }

  // --- Seeing ---

  /** The first picture after a yes, or after a pause, is taken again once nobody is at the mouse. */
  async #see(now: AbortSignal): Promise<OfWindow> {
    const shot = await this.#shoot(now);
    const { app } = shot.window;
    if (this.#held.has(app)) return shot;
    this.#held.add(app);
    this.#tell('waiting');
    await this.#deps.hands.begin({ apps: [...this.#held], seconds: Math.floor(this.#time.leftMs() / 1000) });
    this.#deps.record(this.step, { action: 'look', app: this.#app, outcome: 'done' });
    await this.#quiet.comes(async (ms) => {
      this.#check(now);
      await this.#deps.sleep(ms, now);
    }, () => { this.#deps.pause('user'); });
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
    checkNever(window);
    return { ...shot, window };
  }

  readonly #looker: ControlLooker = {
    id: 'voice:control', name: VOICE_NAME, acts: true,
    allow: (wanted, asking) => this.#allow(wanted, asking),
    mayStill: () => this.#isAllowed && this.#time.leftMs() > 0,
    takeBack: () => { this.#isAllowed = false; },
    isOn: () => this.#deps.isOn(),
  };

  async #allow(wanted: Wanted, { signal, code }: Asking): Promise<void> {
    if (wanted.kind !== 'app') return refuse(NOT_THERE);
    checkNever({ app: wanted.app, title: '', isOurs: false });
    const asked = { step: this.step, who: this.who, app: wanted.app, code, isClickOnly: this.#isAllowed || this.#deps.plans.current()?.answers === 'click', minutes: this.#of.minutes, asksEach: this.#deps.hands.whatIs === undefined };
    if (code !== null || (!this.#isAllowed && needsYes(asked))) {
      this.#tell('asking');
      await this.#deps.allow(asked, signal);
    }
    // It ended, or was paused, as the yes came.
    if (signal.aborted) refuse(CANCELLED);
    if (this.#isAllowed) return;
    this.#isAllowed = true;
    this.#time.begin();
    this.#deps.allowed();
  }

  // --- Thinking ---

  #think(shot: Shot, now: AbortSignal): Promise<Next> {
    this.#tell('thinking');
    const asked = { goal: present(this.#deps.plans.current(), 'the plan').content.goal, step: this.step.step, app: this.#app, before: this.#caution.before };
    const thinker: RunDeps['thinker'] = { ask: (...question) => this.#isTheirs() ? this.#deps.thinker.ask(...question) : refuse(notTheirs(this.who.provider)) };
    return askNext(shot, asked, { thinker, who: this.who, signal: now, sent: () => { if (this.who.provider !== 'local') this.pictures += 1; } });
  }

  /** The user chose them, and nobody else since. */
  #isTheirs(): boolean { return this.#deps.who().provider === this.who.provider; }

  // --- The checks ---

  /** Whether it may still go on, asked again after all that takes time. */
  #check(now: AbortSignal): void {
    if (now.aborted || !this.#deps.plans.mayUseApp(this.step, this.#app)) refuse(CANCELLED);
    if (!this.#deps.isOn()) refuse(TURNED_OFF);
    if (this.#time.leftMs() <= 0) refuse(overAfter(this.#of.minutes));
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

function checkNever(window: Pick<SeenWindow, 'app' | 'title' | 'isOurs' | 'program'>): void {
  const never = whyNever(window);
  if (never) refuse(`Axiboard never uses ${quoted(window.app)}: ${NEVER[never]}`);
}

const cameInTheWay = (app: string, never: Never | undefined): string => `${quoted(app)} came in the way, and Axiboard never uses it. ${never ? NEVER[never] : ''}`.trim();

/** What they have for the user to read comes first: a key may still be down. */
function whyGone(err: unknown): string {
  if (err instanceof NotSeen) return err.forUser;
  return err instanceof Refusal ? err.message : GONE;
}

function outcomeOf(done: Done | null): OnScreen['outcome'] {
  if (done?.done) return 'done';
  return done?.why === 'user' || done?.why === 'stopped' ? 'stopped' : 'failed';
}
