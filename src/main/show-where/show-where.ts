// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where": a step the user does themselves, of a plan they asked to be
// guided through, pointed at on the window of its app. Their click, or what
// they said, is the yes to one look at that window and to nothing more. Whoever
// thinks finds the place in the picture, and Axiboard marks it with the number
// of the step: never with a word of theirs, which may be a page's own.
//
// It points and does nothing: the mouse and the keyboard are not here, and
// nothing this module loads leads to them (test/show-where-no-hands.test.js).

import { isWorkCli, providerLabel, type WorkChoice } from '../../../shared/src/settings-work';
import type { VoicePlanAct, VoicePlanWhere } from '../../common/ipc/voice-plan-api';
import { NEVER, whyNever } from '../hands/never';
import { quoted } from '../manage/confirm-text';
import { isSame } from '../manage/plan-proposals';
import { SPOKEN_WAIT_MS } from '../manage/confirmations';
import { whyNoPictures } from '../reasoning/pictures';
import { neverOf, type Guided } from '../reasoning/plan-work';
import { ReasoningProblem } from '../reasoning/problem';
import type { Thinker } from '../reasoning/thinker';
import { isStillAt } from '../screen-control/same-place';
import type { Eyes, SeenWindow, Wanted } from '../screen/eyes';
import type { Asking, Looker } from '../screen/gate';
import type { Looks } from '../screen/looks';
import { DRAWN_SECONDS } from '../screen/marking';
import { NotSeen } from '../screen/not-seen';
import { CANCELLED, Refusal, refuse } from '../session-control-messages';
import type { OnScreen } from '../voice/voice-changes';
import { VOICE_NAME } from '../voice/voice-id';
import { findPlace } from './find-place';
import { marksAt } from './place-marks';
import type { ToUnlock } from './question';

/** What it sees and draws with, once the app has a screen (screen/looks.ts). `looking`: a look begins or is over, so the keys that end it are to be held, or let go. */
export interface Sights { sees: Eyes['sees']; looks: Pick<Looks, 'shoot' | 'drawOn'>; looking: () => void }

export interface ShowWhereDeps {
  /** The step the user does now, of a plan they are guided through. */
  guided: () => Guided | null;
  /** Who thinks, as the user chose. */
  who: () => WorkChoice;
  thinker: Pick<Thinker, 'ask'>;
  /** Asks the user before anything of theirs goes to a CLI the first time. False: not sent. */
  mayGoOut: (who: WorkChoice, signal: AbortSignal) => Promise<boolean>;
  /** Asks the user where the system has a question of its own; ends the call without a yes. */
  allow: (asked: ToUnlock, signal: AbortSignal) => Promise<void>;
  /** The switch of all that looks at the screen. */
  isOn: () => boolean;
  /** The log of what the voice did: the app and how it ended, never what was seen. */
  record: (step: Guided, done: OnScreen) => void;
  /** What there is to say of it is another. */
  changed: () => void;
  log: { error(...args: unknown[]): void };
}

/** What became of "show me where", said. */
export interface SaidWhere { did: 'looking' | 'none' | 'too-soon' | 'not-shown'; whyNot: string }

/** One look: for this step, at this app, by whom the user read. `sent`: how often its picture left the computer. */
interface Look { step: Guided; app: string; who: WorkChoice; ending: AbortController; sent: number }

const NO_EYES = 'Axiboard cannot look at the screen on this system.';
const WAYLAND = 'With Wayland a program sees only what you pick each time, and is not told where it is on the screen, so Axiboard cannot point at anything.';
const OFF = 'To be shown where, turn on “Let sessions look at the screen” in Settings › Features › Screen.';
const CHOOSE = 'To be shown where, choose Claude Code or the local model, in Settings › Agents.';
const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const ANOTHER = 'Who looks is another one now. Read who gets the picture, then ask again.';
const BUSY = 'It is looking already.';
const SEVERAL = 'This step names more than one app: click the one you mean.';
const CLICK_ONLY = 'A text that others wrote came into the conversation, so this takes a click.';
const NOT_SENT = 'You said no, so nothing was looked at.';
const STOPPED = 'It was stopped, and nothing was drawn.';
const WENT_WRONG = 'Something went wrong, and nothing was drawn.';
const NO_WINDOW = 'The system does not say which window this is, so nothing was drawn.';
const notFound = (app: string): string => `The place for this step is not in what the window of ${quoted(app)} shows now, and it is never guessed. Bring that part into view, then ask again.`;
const changedIn = (app: string): string => `The window of ${quoted(app)} changed while it was looked at, so nothing was drawn. Ask again.`;
const markedIn = (app: string): string => `It is marked in the window of ${quoted(app)}. The mark goes after ${DRAWN_SECONDS} seconds.`;
const takenBack = (provider: string): string => `You took back the yes to ${providerLabel(provider)}, so nothing was drawn.`;

const goesTo = ({ provider }: WorkChoice): string | null => (provider === 'local' ? null : providerLabel(provider));

/** What left the computer for a look; '' for nothing. */
function whatLeft({ who, sent }: Look): string {
  const to = goesTo(who);
  if (to === null || sent === 0) return '';
  return `${sent} ${sent === 1 ? 'picture' : 'pictures'} of the window went to ${to}.`;
}

/** Ends the call for a window that no plan opens to Axiboard, such as a terminal or a password manager. */
function checkNever(window: Pick<SeenWindow, 'app' | 'title' | 'isOurs' | 'program'>): void {
  const never = whyNever(window);
  if (never) refuse(`Axiboard never looks at ${quoted(window.app)}: ${NEVER[never]}`);
}

export class ShowWhere {
  readonly #deps: ShowWhereDeps;
  #sights: Sights | null = null;
  #look: Look | null = null;
  /** What is drawn now, for which step. */
  #mark: { key: string; takeAway: () => void } | null = null;
  /** How the last look ended, for which step. */
  #ended: { key: string; note: string } | null = null;

  constructor(deps: ShowWhereDeps) {
    this.#deps = deps;
  }

  /** The screen is there: it is made after the voice. */
  seeWith(sights: Sights): void {
    this.#sights = sights;
  }

  get isLooking(): boolean {
    return this.#look !== null;
  }

  /** What the board says of it beside a step; null where there is nothing to be shown. */
  of(stepId: string): VoicePlanWhere | null {
    const step = this.#deps.guided();
    const apps = step?.step.id === stepId ? this.#appsOf(step) : [];
    if (!step || !apps.length) return null;
    return { apps, goesTo: goesTo(this.#deps.who()), whyNot: this.#whyNot(), looking: this.#look?.app ?? null, note: this.#ended?.key === step.key ? this.#ended.note : '' };
  }

  /** The user's click: a yes to one look at this app, by the one they read. '' once it looks, or why it does not. */
  show({ plan, stepId, app, goesTo: read }: Omit<Extract<VoicePlanAct, { act: 'show-where' }>, 'act'>): string {
    const step = this.#deps.guided();
    if (step?.step.id !== stepId || !isSame(step.plan, plan)) return NOT_NOW;
    return read === goesTo(this.#deps.who()) ? this.#begin(step, app) : ANOTHER;
  }

  /** The same, said: of the step that was in front as it was said. */
  showByVoice(spokenAt: number): SaidWhere {
    const step = this.#deps.guided();
    const apps = step ? this.#appsOf(step) : [];
    if (!step || !apps.length) return { did: 'none', whyNot: '' };
    if (spokenAt < step.since + SPOKEN_WAIT_MS) return { did: 'too-soon', whyNot: '' };
    const whyNot = this.#beginSaid(step, apps);
    return { did: whyNot ? 'not-shown' : 'looking', whyNot };
  }

  /** The plan changed: what was for a step that is behind goes. */
  follow(): void {
    const key = this.#deps.guided()?.key;
    if (this.#look && this.#look.step.key !== key) this.#end(this.#look, 'stopped', '');
    if (this.#mark && this.#mark.key !== key) this.#takeAway();
  }

  /** The keys, the lock of the screen, or a switch: nothing that was begun goes on. What is drawn goes with the rest (Looks.stop). */
  stop(): void {
    if (this.#look) this.#end(this.#look, 'stopped', STOPPED);
  }

  /** The user took back their yes to whoever looks. */
  disallowed(provider: string): void {
    if (this.#look?.who.provider === provider) this.#end(this.#look, 'stopped', takenBack(provider));
  }

  // --- Before it looks ---

  #appsOf({ step: { apps } }: Guided): string[] {
    const never = neverOf(apps).map(({ app }) => app);
    return apps.filter(app => !never.includes(app));
  }

  #whyNot(): string {
    const sees = this.#sights?.sees ?? 'nothing';
    if (sees !== 'windows') return sees === 'nothing' ? NO_EYES : WAYLAND;
    return this.#deps.isOn() ? whyNoPictures(this.#deps.who(), CHOOSE) : OFF;
  }

  #beginSaid(step: Guided, apps: readonly string[]): string {
    if (step.level === 'click') return CLICK_ONLY;
    return apps.length > 1 ? SEVERAL : this.#begin(step, apps.join(''));
  }

  #begin(step: Guided, app: string): string {
    const why = this.#look ? BUSY : this.#whyNot();
    if (why || !this.#sights) return why;
    if (!this.#appsOf(step).includes(app)) return NOT_NOW;
    this.#takeAway();
    const look: Look = { step, app, who: this.#deps.who(), ending: new AbortController(), sent: 0 };
    this.#look = look;
    this.#ended = null;
    void this.#point(look, this.#sights.looks);
    this.#sights.looking();
    this.#deps.changed();
    return '';
  }

  // --- The look ---

  async #point(look: Look, looks: Sights['looks']): Promise<void> {
    try {
      const takeAway = await this.#draw(look, looks);
      if (this.#look === look) {
        this.#mark = { key: look.step.key, takeAway };
        this.#end(look, 'done', markedIn(look.app));
      } else takeAway();
    } catch (err) {
      this.#end(look, 'failed', this.#wordsOf(err));
    }
  }

  /** One picture is thought about. A second one only says whether the window is still as it was, and goes nowhere. */
  async #draw(look: Look, looks: Sights['looks']): Promise<() => void> {
    const { step, app, who, ending: { signal } } = look;
    const { goal, step: { text } } = step;
    if (isWorkCli(who.provider) && !await this.#deps.mayGoOut(who, signal)) refuse(NOT_SENT);
    const looker = this.#lookerFor(look);
    const shot = await looks.shoot(looker, app, signal);
    const window = shot.window ?? refuse(NO_WINDOW);
    checkNever(window);
    const at = await findPlace(shot, { goal, text, app }, this.#deps.thinker, { who, signal, sent: () => { look.sent += 1; } }) ?? refuse(notFound(app));
    const again = await looks.shoot(looker, app, signal);
    if (!isStillAt(shot, again, [at])) refuse(changedIn(app));
    return looks.drawOn(looker, { shot: again, marks: marksAt(at, step.place, window.area), bare: [at] }, signal);
  }

  /** It only looks: what the user unlocks on a Mac for the mouse and the keyboard is not asked for. */
  #lookerFor(look: Look): Looker {
    const isGoingOn = (): boolean => this.#look === look;
    return {
      // No session has such an id.
      id: 'voice:where', name: VOICE_NAME, isOn: () => this.#deps.isOn(), mayStill: isGoingOn,
      allow: (wanted, asking) => this.#allow(look, wanted, asking), takeBack: () => { /* What was not unlocked ends the look by itself. */ },
    };
  }

  /** The click was the yes. It is asked for once more only where the system asks too, as the user has to know with which code. */
  async #allow({ step, who }: Look, wanted: Wanted, { signal, code }: Asking): Promise<void> {
    if (wanted.kind !== 'app') return refuse(NO_WINDOW);
    checkNever({ app: wanted.app, title: '', isOurs: false });
    if (code !== null) await this.#deps.allow({ step, app: wanted.app, goesTo: goesTo(who), code }, signal);
    if (signal.aborted) refuse(CANCELLED);
  }

  /** Once for each look, whatever ends it first. */
  #end(look: Look, outcome: OnScreen['outcome'], how: string): void {
    if (this.#look !== look) return;
    this.#look = null;
    look.ending.abort();
    this.#ended = { key: look.step.key, note: [how, whatLeft(look)].filter(Boolean).join(' ') };
    this.#deps.record(look.step, { action: 'look', app: look.app, outcome });
    this.#sights?.looking();
    this.#deps.changed();
  }

  #takeAway(): void {
    this.#mark?.takeAway();
    this.#mark = null;
  }

  #wordsOf(err: unknown): string {
    if (err instanceof NotSeen) return err.forUser;
    if (err instanceof Refusal || err instanceof ReasoningProblem) return err.message;
    this.#deps.log.error('[voice] the place of a step could not be shown:', err);
    return WENT_WRONG;
  }
}
