// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mouse and the keyboard for the steps of the voice's plans, put together
// with the app: the eyes and the hands of this system (screen-wiring.ts), who
// thinks, the frame that shows it, and all that pauses it: the user at the
// mouse, a word, a click, the stop keys, the lock and the sleep.

import { setTimeout as delay } from 'node:timers/promises';
import { present } from '../../common/present';
import { fieldsOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import { registerScreenControl } from '../ipc/screen-control';
import { cloakReader } from '../listening/cloaked';
import type { HeardMeanwhile } from '../listening/name-watch';
import type { Confirmations } from '../manage/confirmations';
import { SHORT_MINUTES } from '../screen/consents';
import { StepControl } from '../screen-control/control';
import { FrameWindow, type FrameWindowDeps } from '../screen-control/frame-window';
import { CONTROL_MINUTES } from '../screen-control/limits';
import { allowControl, type Stops, type ToAllow } from '../screen-control/question';
import { controlIn } from '../voice/vocabulary';
import type { ScreenOfApp } from './screen-wiring';
import type { Voice } from './voice-wiring';

export interface ScreenControlDeps extends Pick<FrameWindowDeps, 'app' | 'BrowserWindow' | 'appPaths' | 'platform'> {
  /** Electron's. */
  display: FrameWindowDeps['screen'];
  ipcMain: Pick<IpcMainLike, 'handle'>;
  screen: ScreenOfApp;
  voice: Pick<Voice, 'plans' | 'changes' | 'sessions' | 'permissions'> & { board: Pick<Voice['board'], 'work' | 'where' | 'thinker' | 'chosen' | 'forgetPictures'>; listening: Pick<Voice['listening'], 'during' | 'onChange'> };
  confirmations: () => Pick<Confirmations, 'request'>;
  /** The id that a session has now. */
  currentId: (sessionId: string) => string;
  /** The saved settings of the app. */
  getSettings: () => unknown;
  log: FrameWindowDeps['log'];
}

export interface ScreenControlOfApp {
  control: StepControl;
  /** Whether a session, by the id it has now, may see something of the screen or is of the step that uses it: no phone writes in it meanwhile. */
  isOpenTo: (sessionId: string) => boolean;
}

/** What is said while it uses the screen: anyone's stop and pause count, and nobody's word has it go on, as a sound of the computer can say that too (voice/levels.ts). */
function decisionIn({ text }: HeardMeanwhile): 'stop' | 'pause' | null {
  const kind = controlIn(text)?.kind;
  if (kind === 'stop' || kind === 'cancel') return 'stop';
  return kind === 'pause' ? kind : null;
}

/** What the microphone is open for while the user lets it use the screen: those words, and nothing else. */
class Ears {
  readonly #listening: ScreenControlDeps['voice']['listening'];
  readonly #hear: (said: HeardMeanwhile) => void;
  #end: (() => void) | null = null;
  canHear = false;

  constructor(listening: ScreenControlDeps['voice']['listening'], hear: (said: HeardMeanwhile) => void) {
    this.#listening = listening;
    this.#hear = hear;
    listening.onChange(({ state: { mode, isHearing, problem } }) => {
      this.canHear = mode === 'always' && isHearing && problem === null;
    });
  }

  open(): void {
    this.#end ??= this.#listening.during(this.#hear);
  }

  close(): void {
    this.#end?.();
    this.#end = null;
  }
}

/**
 * Measured on windows made for it: the local model said that a step was done when it was not, and exported eight times what was asked for once.
 * This is the only place that keeps the screen from it.
 */
const NOT_TO_THE_LOCAL = 'The local model is not reliable enough to use the screen. Choose Claude Code in Settings › CLIs & sessions, or choose Guide me and do it yourself.';

const anyOf = new Intl.ListFormat('en', { type: 'disjunction' });

/** `keys`: those that end all that uses the screen, where they could be held. */
function stopsOf(keys: string | null, canHear: boolean): Stops {
  const ways = ['Touch the mouse or the keyboard', ...(keys ? [`press ${keys}`] : []), ...(canHear ? ['say “pause”'] : [])];
  return {
    pause: `${anyOf.format(ways)}.`,
    end: `${canHear ? 'Say “stop”, or click' : 'Click'} Stop in the small window that shows what Axiboard does. It ends the whole plan.`,
  };
}

/** The frame that shows that Axiboard uses the screen. */
function frameOf(deps: ScreenControlDeps, hands: () => ReturnType<ScreenOfApp['hands']>): FrameWindow {
  const { display, platform, log } = deps;
  return new FrameWindow({
    ...deps,
    screen: display,
    under: (at) => present(hands(), 'the hands').under(at),
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a native library only Windows needs, and only once it uses the screen
    isCloaked: platform === 'win32' ? cloakReader(() => require('koffi') as typeof import('koffi'), log) : () => false,
  });
}

/** What a word or a click decides of the step that runs. */
function decisionsOf(control: () => StepControl, plans: ScreenControlDeps['voice']['plans']) {
  return {
    pause: () => {
      control().pause('asked');
    },
    resume: () => plans.resume(),
    stop: () => plans.stop(),
    'do-it': () => {
      control().doIt();
    },
  };
}

interface ControlParts {
  hands: ReturnType<ScreenOfApp['hands']>;
  frame: FrameWindow;
  ears: Ears;
  followKeys: () => void;
}

/** What does a step of the plan, one act a picture, with the user's yes. */
function stepControlOf(deps: ScreenControlDeps, { hands, frame, ears, followKeys }: ControlParts): StepControl {
  const {
    voice: { plans, changes, board, permissions },
    screen,
    confirmations,
    getSettings,
  } = deps;
  const hasOthersText = (): boolean => plans.current()?.level === 'click';
  // A code is for the question of the Mac, which comes right after: the user must have read it.
  const isAllowed = ({ step: { step }, code }: ToAllow): boolean => code === null && permissions.mayUseScreen(step, hasOthersText());
  const control: StepControl = new StepControl({
    plans,
    sights: screen.looks,
    hands,
    sign: frame,
    thinker: board.thinker,
    who: board.chosen,
    whyNotTo: ({ provider }) => (provider === 'local' ? NOT_TO_THE_LOCAL : ''),
    allow: (asked, signal) => (isAllowed(asked) ? Promise.resolve() : allowControl(confirmations(), { ...asked, stops: stopsOf(screen.stopKeys(), ears.canHear) }, signal)),
    mayPressAll: () => permissions.mayPressAll(hasOthersText()),
    isOn: () => fieldsOf(getSettings()).axiboardUsesScreen === true,
    isShortcut: screen.isShortcut,
    minutes: async () => ((await screen.canTellLock()) ? CONTROL_MINUTES : SHORT_MINUTES),
    record: (step, done) => {
      changes.onScreen(step, done);
    },
    changed: () => {
      frame.show(control.now());
    },
    allowed: () => {
      ears.open();
    },
    running: () => {
      followKeys();
      if (control.key === null) ears.close();
    },
    clock: { steady: () => performance.now(), wall: () => Date.now() },
    sleep: (ms, signal) => delay(ms, undefined, { signal }),
  });
  return control;
}

/** Where a step is shown sees through the same screen, and what takes the screen away stops both. */
function followScreen({ voice: { board }, screen }: ScreenControlDeps, control: StepControl): void {
  board.where.seeWith({ sees: screen.sees, looks: screen.looks, looking: screen.holdKeysWhile(() => board.where.isLooking) });
  screen.onStop((isTurnedOff) => {
    board.where.stop();
    if (!isTurnedOff) {
      control.pause('screen');
      return;
    }
    control.turnedOff();
    board.forgetPictures();
  });
}

export function createScreenControl(deps: ScreenControlDeps): ScreenControlOfApp {
  const {
    voice: { plans, sessions, board, listening },
    screen,
    ipcMain,
    currentId,
  } = deps;
  const hands: ReturnType<ScreenOfApp['hands']> = screen.hands({
    touched: () => {
      control.touched();
    },
  });
  const frame = frameOf(deps, () => hands);
  const decide = decisionsOf(() => control, plans);
  const ears = new Ears(listening, (said) => {
    const decision = decisionIn(said);
    if (decision) decide[decision]();
  });
  const control = stepControlOf(deps, {
    hands,
    frame,
    ears,
    followKeys: () => {
      followKeys();
    },
  });
  const followKeys = screen.holdKeysWhile(() => control.key !== null, { acts: true });
  followScreen(deps, control);
  registerScreenControl(ipcMain, { isFrame: (page) => frame.isPage(page), now: () => control.now(), ask: decide });
  board.work.useScreen(control);
  const isOfItsStep = (id: string): boolean => control.key !== null && sessions.startedFor(control.key).some(({ sessionId }) => currentId(sessionId) === id);
  return { control, isOpenTo: (id) => screen.isOpenTo(id) || isOfItsStep(id) };
}
