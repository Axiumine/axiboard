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
import { NEVER, whyNever, type Touched } from '../hands/never';
import { quoted } from '../manage/confirm-text';
import { isSame } from '../manage/plan-proposals';
import { SPOKEN_WAIT_MS, whyNotHeard } from '../manage/confirmations';
import { Sight } from '../manage/sight';
import { whyNoPictures } from '../reasoning/pictures';
import { neverOf, type Guided } from '../reasoning/plan-work';
import { ReasoningProblem } from '../reasoning/problem';
import type { Thinker } from '../reasoning/thinker';
import { placeAsShown } from '../screen-control/same-place';
import type { Eyes, Wanted } from '../screen/eyes';
import type { Asking, Looker } from '../screen/gate';
import type { Looks } from '../screen/looks';
import { DRAWN_SECONDS } from '../screen/marking';
import { NotSeen } from '../screen/not-seen';
import { CANCELLED, Refusal, refuse } from '../session-control-messages';
import type { OnScreen } from '../voice/voice-changes';
import { VOICE_NAME } from '../voice/voice-id';
import { findPlace } from './find-place';
import { InFront, toLook, toMark, type Clock } from './in-front';
import { filledBy, marksAt, sidesOf } from './place-marks';
import type { ToUnlock } from './question';

type ShowWhereAct = Extract<VoicePlanAct, { act: 'show-where' }>;

/** What it sees and draws with, once the app has a screen (screen/looks.ts). `looking`: a look begins or is over, so the keys that end it are to be held, or let go. */
export interface Sights {
  sees: Eyes['sees'];
  looks: Pick<Looks, 'unlock' | 'findInFront' | 'shoot' | 'firstBare' | 'drawOn'>;
  looking: () => void;
}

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
  clock: Clock;
  log: { error(...args: unknown[]): void };
}

/** Where the board says who gets the picture of a step: `goesTo`, as it is written there. */
export type ReadWhere = Pick<ShowWhereAct, 'plan' | 'stepId'> & { goesTo: string };

/** What became of "show me where", said. */
export interface SaidWhere {
  did: 'looking' | 'none' | 'too-soon' | 'not-shown';
  whyNot: string;
}

/** One look: for this step, at this app, by whom the user read. `sent`: how often its picture left the computer. `waits`: what the user has to do for it to go on. */
interface Look {
  step: Guided;
  app: string;
  who: WorkChoice;
  ending: AbortController;
  sent: number;
  waits: string;
}

const NO_EYES = 'Axiboard cannot look at the screen on this system.';
const WAYLAND = 'With Wayland a program sees only what you pick each time, and is not told where it is on the screen, so Axiboard cannot point at anything.';
const OFF = 'To be shown where, turn on “Let sessions look at the screen” in Settings › Features › Screen.';
const CHOOSE = 'To be shown where, choose Claude Code or the local model, in Settings › CLIs & sessions.';
const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const ANOTHER = 'Who looks is another one now. Read who gets the picture, then ask again.';
const BUSY = 'It is looking already.';
const SEVERAL = 'This step names more than one app: click the one you mean.';
const CLICK_ONLY = 'A text that others wrote came into the conversation, so this takes a click.';
const NOT_SENT = 'You said no, so nothing was looked at.';
const STOPPED = 'It was stopped, and nothing was drawn.';
const WENT_WRONG = 'Something went wrong, and nothing was drawn.';
const NO_WINDOW = 'The system does not say which window this is, so nothing was drawn.';
const readFirst = (to: string): string => `The picture goes to ${to}. Read that in the step, then click “Show me where”.`;
const notFound = (app: string): string => `The place for this step is not in what the window of ${quoted(app)} shows now, and it is never guessed. Bring that part into view, then ask again.`;
const changedIn = (app: string): string => `The window of ${quoted(app)} changed while it was looked at, so nothing was drawn. Ask again.`;
const markedIn = (app: string): string => `It is marked in the window of ${quoted(app)}. The mark goes after ${DRAWN_SECONDS} seconds.`;
const takenBack = (provider: string): string => `You no longer allow ${providerLabel(provider)}, so nothing was drawn. “Show me where” asks you for a new yes.`;

const goesTo = ({ provider }: WorkChoice): string | null => (provider === 'local' ? null : providerLabel(provider));

/** What left the computer for a look; '' for nothing. */
function whatLeft({ who, sent }: Look): string {
  const to = goesTo(who);
  if (to === null || sent === 0) return '';
  return `${sent} ${sent === 1 ? 'picture' : 'pictures'} of the window went to ${to}.`;
}

/** Ends the call for a window that no plan opens to Axiboard, such as a terminal or a password manager. */
function checkNever(window: Touched): void {
  const never = whyNever(window);
  if (never) refuse(`Axiboard never looks at ${quoted(window.app)}: ${NEVER[never]}`);
}

export class ShowWhere {
  readonly #deps: ShowWhereDeps;
  #sights: Sights | null = null;
  #look: Look | null = null;
  /** What is drawn now, for which look. */
  #mark: { look: Look; takeAway: () => void } | null = null;
  /** What there is to say of the last look, for which step. */
  #ended: { key: string; note: string } | null = null;
  /** The windows that show who gets the picture, for which step. */
  #read: { key: string; goesTo: string; sight: Sight } | null = null;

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
    const { app: looking = null, waits = '' } = this.#look ?? {};
    return { apps, goesTo: goesTo(this.#deps.who()), whyNot: this.#whyNot(), looking, waits, note: this.#ended?.key === step.key ? this.#ended.note : '' };
  }

  /** The user's click: a yes to one look at this app, by the one they read. '' once it looks, or why it does not. */
  show({ plan, stepId, app, goesTo: read }: Omit<ShowWhereAct, 'act'>): string {
    const step = this.#deps.guided();
    if (step?.step.id !== stepId || !isSame(step.plan, plan)) return NOT_NOW;
    return read === goesTo(this.#deps.who()) ? this.#begin(step, app) : ANOTHER;
  }

  /** A page shows who gets the picture of a step, with nothing over it, or does not any more (manage/sight.ts). */
  inSight({ plan, stepId, goesTo: to }: ReadWhere, page: number, isInSight: boolean): void {
    const step = this.#deps.guided();
    if (step?.step.id !== stepId || !isSame(step.plan, plan)) return;
    if (this.#read?.key !== step.key || this.#read.goesTo !== to) this.#read = { key: step.key, goesTo: to, sight: new Sight() };
    this.#read.sight.tell(page, isInSight, this.#deps.clock.now());
  }

  /** The same, said: of the step that was in front as it was said. */
  showByVoice(spokenAt: number): SaidWhere {
    const step = this.#deps.guided();
    const apps = step ? this.#appsOf(step) : [];
    if (!step || !apps.length) return { did: 'none', whyNot: '' };
    if (spokenAt < step.since + SPOKEN_WAIT_MS) return { did: 'too-soon', whyNot: '' };
    const whyNot = this.#beginSaid(step, apps, spokenAt);
    return { did: whyNot ? 'not-shown' : 'looking', whyNot };
  }

  /** The plan changed: what was for a step that is behind goes. */
  follow(): void {
    const key = this.#deps.guided()?.key;
    if (this.#look && this.#look.step.key !== key) this.#end(this.#look, 'stopped', '');
    if (this.#mark && this.#mark.look.step.key !== key) this.#takeAway();
  }

  /** The keys, the lock of the screen, or a switch: nothing that was begun goes on. What is drawn goes with the rest (Looks.stop). */
  stop(): void {
    if (this.#look) this.#end(this.#look, 'stopped', STOPPED);
  }

  /** The user took back their yes to whoever looks. */
  disallowed(provider: string): void {
    if (this.#look?.who.provider === provider) this.#end(this.#look, 'stopped', takenBack(provider));
  }

  /** Who thinks may be another one now: nothing goes on for the one the user chose no longer. */
  settingsChanged(): void {
    if (this.#look && !this.#isTheirs(this.#look)) this.#end(this.#look, 'stopped', ANOTHER);
  }

  // --- Before it looks ---

  #appsOf({ step: { apps } }: Guided): string[] {
    const never = neverOf(apps).map(({ app }) => app);
    return apps.filter((app) => !never.includes(app));
  }

  #whyNot(): string {
    const sees = this.#sights?.sees ?? 'nothing';
    if (sees !== 'windows') return sees === 'nothing' ? NO_EYES : WAYLAND;
    return this.#deps.isOn() ? whyNoPictures(this.#deps.who(), CHOOSE) : OFF;
  }

  #beginSaid(step: Guided, apps: readonly string[], spokenAt: number): string {
    if (step.level === 'click') return CLICK_ONLY;
    if (apps.length > 1) return SEVERAL;
    const to = goesTo(this.#deps.who());
    if (to === null || this.#look || this.#whyNot() || this.#wasRead(step, to, spokenAt)) return this.#begin(step, apps.join(''));
    // What was said is a yes only to what could be read by then: the step says it now, and takes a click.
    this.#ended = { key: step.key, note: readFirst(to) };
    this.#deps.changed();
    return readFirst(to);
  }

  /** Whether the user could read who gets the picture before they began to say it. */
  #wasRead({ key }: Guided, to: string, spokenAt: number): boolean {
    const read = this.#read;
    return read !== null && read.key === key && read.goesTo === to && whyNotHeard(spokenAt, read.sight, this.#deps.clock.now()) === null;
  }

  #begin(step: Guided, app: string): string {
    const why = this.#look ? BUSY : this.#whyNot();
    if (why || !this.#sights) return why;
    if (!this.#appsOf(step).includes(app)) return NOT_NOW;
    this.#takeAway();
    const look: Look = { step, app, who: this.#deps.who(), ending: new AbortController(), sent: 0, waits: '' };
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
        this.#mark = { look, takeAway };
        this.#end(look, 'done', markedIn(look.app));
      } else takeAway();
    } catch (err) {
      // What ended it has said why.
      if (this.#look === look) this.#end(look, 'failed', this.#wordsOf(err));
    }
  }

  /** One picture is thought about. A second one only says whether the window is still as it was, and goes nowhere. */
  async #draw(look: Look, looks: Sights['looks']): Promise<() => void> {
    const { step, app, who } = look;
    const { signal } = look.ending;
    const { goal } = step;
    const { text } = step.step;
    if (isWorkCli(who.provider) && !(await this.#deps.mayGoOut(who, signal))) refuse(NOT_SENT);
    const looker = this.#lookerFor(look);
    await looks.unlock(looker, app, signal);
    const front = new InFront({
      looks,
      looker,
      app,
      signal,
      clock: this.#deps.clock,
      check: checkNever,
      waits: (what) => {
        this.#waits(look, what);
      },
    });
    const shot = await front.shoot(toLook(app));
    const window = shot.window ?? refuse(NO_WINDOW);
    // Once more, with its title: a Mac tells it only now.
    checkNever(window);
    const at =
      (await findPlace(shot, { goal, text, app }, this.#thinkerFor(look), {
        who,
        signal,
        sent: () => {
          look.sent += 1;
        },
      })) ?? refuse(notFound(app));
    const again = await placeAsShown(shot, at, { first: await front.shoot(toMark(app)), again: () => front.again() });
    if (again?.window?.title !== window.title) return refuse(changedIn(app));
    const sides = sidesOf(at);
    const first = await looks.firstBare(window, sides.map(filledBy));
    const side = sides.find((_, index) => index === first);
    const bare = [at, ...(side ? filledBy(side) : [])];
    return looks.drawOn(
      looker,
      {
        shot: again,
        marks: marksAt(at, side, step.place),
        bare,
        gone: () => {
          this.#gone(look);
        },
      },
      signal,
    );
  }

  /** Right before each question, whoever it goes to has to be the one the user chooses. */
  #thinkerFor(look: Look): ShowWhereDeps['thinker'] {
    return { ask: (...question) => (this.#isTheirs(look) ? this.#deps.thinker.ask(...question) : refuse(ANOTHER)) };
  }

  #isTheirs({ who }: Look): boolean {
    return this.#deps.who().provider === who.provider;
  }

  #waits(look: Look, what: string): void {
    if (look.waits === what) return;
    look.waits = what;
    this.#deps.changed();
  }

  /** It only looks: what the user unlocks on a Mac for the mouse and the keyboard is not asked for. */
  #lookerFor(look: Look): Looker {
    const isGoingOn = (): boolean => this.#look === look;
    return {
      // No session has such an id.
      id: 'voice:where',
      name: VOICE_NAME,
      isOn: () => this.#deps.isOn(),
      mayStill: isGoingOn,
      allow: (wanted, asking) => this.#allow(look, wanted, asking),
      takeBack: () => {
        /* What was not unlocked ends the look by itself. */
      },
    };
  }

  /** The click was the yes. It is asked for once more only where the system asks too, as the user has to know with which code. */
  async #allow({ step, who }: Look, wanted: Wanted, { signal, code }: Asking): Promise<void> {
    if (wanted.kind !== 'app') return refuse(NO_WINDOW);
    checkNever({ app: wanted.app, title: '', isOurs: false });
    if (code !== null) await this.#deps.allow({ step, app: wanted.app, goesTo: goesTo(who), code }, signal);
    if (signal.aborted) refuse(CANCELLED);
  }

  /** Once for each look: only the one that goes on is ended. */
  #end(look: Look, outcome: OnScreen['outcome'], how: string): void {
    this.#look = null;
    look.ending.abort();
    this.#ended = { key: look.step.key, note: [how, whatLeft(look)].filter(Boolean).join(' ') };
    this.#deps.record(look.step, { action: 'look', app: look.app, outcome });
    this.#sights?.looking();
    this.#deps.changed();
  }

  #takeAway(): void {
    const mark = this.#mark;
    if (!mark) return;
    this.#gone(mark.look);
    mark.takeAway();
  }

  /** The mark is no longer there, whatever took it away: that it is goes too. */
  #gone(look: Look): void {
    if (this.#mark?.look !== look) return;
    this.#mark = null;
    this.#ended = { key: look.step.key, note: whatLeft(look) };
    this.#deps.changed();
  }

  #wordsOf(err: unknown): string {
    if (err instanceof NotSeen) return err.forUser;
    if (err instanceof Refusal || err instanceof ReasoningProblem) return err.message;
    this.#deps.log.error('[voice] the place of a step could not be shown:', err);
    return WENT_WRONG;
  }
}
