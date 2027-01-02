// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking at the screen, put together with the app: the eyes of this system,
// what the user allowed, what is drawn, and the two tools a session has for it.
// All of it ends together (stop): with the keys, the lock of the screen, the
// sleep of the computer and the switch in the settings.

import { spawn as spawnProcess } from 'node:child_process';
import type * as Electron from 'electron';
import { fieldsOf, isList } from '../../common/unknown-values';
import { page, worker } from '../app-paths';
import type { Sink } from '../broadcast';
import type { Hands } from '../hands/hands';
import { asAccelerator, type Keys } from '../hands/keys';
import { MacHands } from '../hands/mac-hands';
import { processHands, type SpawnHands } from '../hands/system-hands';
import { isActingOn, whyNotTried, type Here } from '../hands/tried';
import { LockWatch } from '../listening/lock-watch';
import type { DbModule } from '../main-types';
import { CONSENT_MINUTES, Consents, SHORT_MINUTES } from '../screen/consents';
import { Drawings } from '../screen/drawings';
import { lockState, type LockState, type ScreenLockDeps } from '../screen/lock';
import { SessionLookers } from '../screen/lookers';
import { Looks } from '../screen/looks';
import { ScreenTools } from '../screen/screen-tools';
import { SignedYes } from '../screen/signed-yes';
import { StopKeys } from '../screen/stop-keys';
import { eyesFor, NoEyes, type EyesDeps } from '../screen/system-eyes';
import type { Eyes } from '../screen/eyes';
import { MacEyes } from '../screen/mac-eyes';
import { MacProgram, foundProgram, type MacProgramFound } from '../screen/mac-program';
import { WindowLister, type ListerChild } from '../screen/window-lister';
import type { SessionControlWiring } from './session-control-wiring';

export interface ScreenDeps extends Pick<EyesDeps, 'platform' | 'arch' | 'env'> {
  electron: Omit<EyesDeps['electron'], 'BrowserWindow'> & {
    BrowserWindow: EyesDeps['electron']['BrowserWindow'] & { getFocusedWindow(): Electron.BrowserWindow | null } & (new (options: Electron.BrowserWindowConstructorOptions) => Electron.BrowserWindow);
    globalShortcut: Pick<Electron.GlobalShortcut, 'register' | 'unregister' | 'isRegistered'>;
    powerMonitor: ScreenLockDeps['powerMonitor'] & Pick<Electron.PowerMonitor, 'on'>;
    utilityProcess: { fork: (file: string, args: string[], options: { serviceName: string; stdio: 'ignore' }) => ListerChild };
  };
  sessionTools: Pick<SessionControlWiring, 'host' | 'serveScreen'>;
  db: Pick<DbModule, 'getMeta' | 'getCachedSessionInfo' | 'setSetting' | 'withImmediateTransaction'> & { getSetting(key: string): unknown };
  addSink: (sink: Sink) => unknown;
  run: ScreenLockDeps['run'];
  log: { error: (...args: unknown[]) => void };
  /** The plan on the voice's board waits for a yes. */
  isBoardAsking?: () => boolean;
  /** The program that sees the screen of a Mac; null when the app has none. */
  macProgram?: MacProgramFound | null;
  /** Starts the process of the hands. */
  spawn?: SpawnHands;
  /** The program that runs: the app's own when it is left out. */
  execPath?: string;
  /** Axiboard Server: it has no screen, so nothing is seen, no window is listed and there are no hands. */
  isServer?: boolean;
}

/** The switches it is under: of the sessions that look, and of Axiboard's own mouse and keyboard. */
const SWITCHES = ['agentsSeeScreen', 'axiboardUsesScreen'] as const;

const hereOf = ({ platform, execPath = process.execPath }: ScreenDeps): Here => ({ platform, execPath });

/** Turned on where there are no mouse and keyboard yet, as in a test package before: it would come on by itself with the version that has them. */
function turnOffWhatIsNotHere(deps: ScreenDeps): void {
  const { db } = deps;
  if (!whyNotTried(hereOf(deps))) return;
  db.withImmediateTransaction(() => {
    const settings = fieldsOf(db.getSetting('global'));
    if (settings.axiboardUsesScreen === true) db.setSetting('global', { ...settings, axiboardUsesScreen: false });
  });
}

class ScreenAccess {
  readonly tools: ScreenTools;
  readonly signedYes: SignedYes;
  private readonly deps: ScreenDeps;
  private readonly consents: Consents;
  private readonly drawings: Drawings;
  private readonly keys: StopKeys;
  private readonly looks: Looks;
  /** The program that has the eyes and the hands of a Mac; null elsewhere, and where it is not in the app. */
  private readonly mac: { program: MacProgram; hands: MacHands; name: string } | null;
  private readonly eyes: Eyes;
  private readonly watch: LockWatch;
  private readonly lockState: () => Promise<LockState>;
  private readonly stopped = new Set<(isTurnedOff: boolean) => void>();
  /** What else than a session uses the screen, each with whether it does now. */
  private readonly users = new Set<() => boolean>();
  /** Of those, what uses the mouse and the keyboard. */
  private readonly actors = new Set<() => boolean>();
  private touched: () => void = () => {
    /* Nobody has the hands yet. */
  };
  private wereOn: readonly string[];

  constructor(deps: ScreenDeps) {
    this.deps = deps;
    const {
      platform,
      electron,
      sessionTools: { host },
      db,
      log,
    } = deps;
    this.keys = new StopKeys({
      platform,
      shortcuts: electron.globalShortcut,
      pressed: () => {
        this.stop();
      },
      isNeeded: () => this.isInUse(),
    });
    this.consents = new Consents({
      changed: () => {
        this.follow();
      },
    });
    this.drawings = new Drawings({ platform, BrowserWindow: electron.BrowserWindow, screen: electron.screen, page: page('annotations.html'), keys: this });
    this.mac = this.ofThisMac();
    this.signedYes = new SignedYes({ program: this.mac?.program ?? null, settings: { getSetting: (key) => db.getSetting(key), setSetting: (key, value) => db.setSetting(key, value) } });
    this.eyes = this.ofThisSystem();
    this.lockState = lockState({ platform, env: deps.env, powerMonitor: electron.powerMonitor, run: deps.run });
    this.watch = new LockWatch({
      isLocked: () => this.isLockedMeanwhile(),
      onChange: () => {
        /* It ended all of it already. */
      },
    });
    this.looks = new Looks({
      eyes: this.eyes,
      isOn: () => this.isOn('agentsSeeScreen'),
      isLocked: () => this.isLocked(),
      drawings: this.drawings,
      inFront: () => electron.BrowserWindow.getFocusedWindow()?.getBounds() ?? null,
      isSign: (id) => electron.BrowserWindow.getAllWindows().some((win) => !win.isFocusable() && win.getMediaSourceId().split(':')[1] === id),
      isAsking: () => host.app.confirmations().list().length > 0 || deps.isBoardAsking?.() === true,
      isActing: () => this.isActing(),
    });
    const minutes = async (): Promise<number> => ((await this.lockState()) === 'unknown' ? SHORT_MINUTES : CONSENT_MINUTES);
    const lookers = new SessionLookers({ consents: this.consents, stopKeys: () => this.keys.name, minutes, canSign: this.canSign, app: host.app, settingsFor: host.settingsFor, liveState: host.liveState, db });
    this.tools = new ScreenTools({ looks: this.looks, lookers, isOn: () => this.isOn('agentsSeeScreen'), sees: this.eyes.sees, log });
    this.wereOn = this.areOn();
  }

  /** Nothing is drawn, nothing that was seen is kept, what is going on ends, and nobody may look without a new yes. */
  readonly stop = (): void => {
    this.end(false);
  };

  private readonly canSign = async (): Promise<boolean> => (await this.signedYes.phones()).length > 0;

  private end(isTurnedOff: boolean): void {
    this.looks.stop();
    this.consents.endAll();
    this.eyes.close();
    for (const listener of [...this.stopped]) listener(isTurnedOff);
    this.follow();
  }

  /** The keys that end all of it, by name; null when they could not be held. */
  get name(): string | null {
    return this.keys.name;
  }

  /** What there is to stop may be another: the keys are held, and on Linux the lock is looked for, while there is anything. */
  readonly follow = (): void => {
    // What was drawn before would be over what is clicked.
    if (this.isActing() && this.drawings.isShown) this.looks.clearMarks();
    this.keys.follow();
    this.watch.follow(this.deps.platform === 'linux' && this.isInUse());
  };

  /** What the rest of the app may know of it. */
  forApp(): ScreenOfApp {
    return {
      looks: this.looks,
      hands: (deps) => this.hands(deps),
      onStop: (listener) => {
        this.stopped.add(listener);
        return () => {
          this.stopped.delete(listener);
        };
      },
      holdKeysWhile: (isUsed, { acts = false } = {}) => {
        this.users.add(isUsed);
        if (acts) this.actors.add(isUsed);
        return this.follow;
      },
      sees: this.eyes.sees,
      stopKeys: () => this.keys.name,
      isShortcut: (keys) => this.deps.electron.globalShortcut.isRegistered(asAccelerator(keys, this.deps.platform)),
      signedYes: this.signedYes,
      canSign: this.canSign,
      canTellLock: async () => (await this.lockState()) !== 'unknown',
    };
  }

  hear(channel: string, [first, second]: unknown[]): void {
    if (channel === 'confirmations-changed' && isList(first) && first.length) this.looks.clearMarks();
    if (channel === 'global-settings-changed') this.lookAtSwitches();
    if (channel === 'process-exited') this.forget(String(first));
    if (channel === 'session-detected' || channel === 'session-forked') this.rekey(String(first), String(second));
  }

  /** One that was turned off ends all of it, whatever the other says, and what the user unlocked is locked again. */
  private lookAtSwitches(): void {
    const areOn = this.areOn();
    const isLess = this.wereOn.some((name) => !areOn.includes(name));
    // As the user turns it on, and never of itself.
    if (areOn.includes('axiboardUsesScreen') && !this.wereOn.includes('axiboardUsesScreen')) this.mac?.hands.askToAct();
    this.wereOn = areOn;
    if (!isLess) return;
    this.end(true);
    this.eyes.lock();
    this.looks.reopen();
  }

  private areOn(): readonly string[] {
    return SWITCHES.filter((name) => this.isOn(name));
  }

  /** Whether there is a yes or a question for one, or something else that uses it. */
  private isInUse(): boolean {
    return this.consents.isAny || this.drawings.isShown || [...this.users].some((isUsed) => isUsed());
  }

  private isActing(): boolean {
    return [...this.actors].some((acts) => acts());
  }

  private forget(sessionId: string): void {
    this.consents.endThoseOf(sessionId);
    this.looks.shots.forgetThoseOf(sessionId);
  }

  private rekey(from: string, to: string): void {
    this.consents.rekey(from, to);
    this.looks.shots.rekey(from, to);
  }

  /** Off until the user turns it on. */
  private isOn(name: (typeof SWITCHES)[number]): boolean {
    const settings = this.deps.db.getSetting('global');
    return name === 'axiboardUsesScreen' ? isActingOn(settings, hereOf(this.deps)) : fieldsOf(settings)[name] === true;
  }

  private ofThisMac(): ScreenAccess['mac'] {
    const { platform, macProgram = platform === 'darwin' ? foundProgram() : null } = this.deps;
    if (!macProgram) return null;
    const { name, start, isDebugged } = macProgram;
    const program = new MacProgram({
      start,
      isDebugged,
      stopped: this.stop,
      touched: () => {
        this.touched();
      },
    });
    return { program, name, hands: new MacHands({ program, name }) };
  }

  private ofThisSystem(): Eyes {
    const { platform, arch, env, electron, isServer } = this.deps;
    if (this.mac) return new MacEyes({ program: this.mac.program, nativeImage: electron.nativeImage, name: this.mac.name });
    // What it prints goes nowhere: it knows the titles of the windows.
    const lister = new WindowLister({ fork: () => electron.utilityProcess.fork(worker('window-list'), [], { serviceName: 'Axiboard Windows', stdio: 'ignore' }) });
    const deps: EyesDeps = { platform, arch, env, electron, lister, aside: (look) => this.drawings.aside(look) };
    return isServer ? new NoEyes(deps) : eyesFor(deps);
  }

  private hands({ touched }: { touched: () => void }): Hands | null {
    const {
      env,
      electron: { screen },
      spawn = spawnProcess,
      isServer,
    } = this.deps;
    if (isServer || whyNotTried(hereOf(this.deps))) return null;
    if (this.mac) {
      this.touched = touched;
      return this.mac.hands;
    }
    // What tells of no windows cannot say whose is the one under the mouse.
    return this.eyes.sees === 'windows' ? processHands({ env, screen, spawn, touched }) : null;
  }

  /** On Linux nobody tells when the screen is locked, so it is asked for as long as the screen is in use, also when nobody looks. */
  private async isLockedMeanwhile(): Promise<boolean> {
    if (this.isInUse()) return this.isLocked();
    this.watch.follow(false);
    return false;
  }

  /** Whoever finds out that it is locked ends all of it. Once nobody can tell any more, what the user let lasts no longer than where nobody ever could. */
  private async isLocked(): Promise<boolean> {
    const state = await this.lockState();
    if (state === 'locked') this.stop();
    if (state === 'unknown') this.consents.shorten(SHORT_MINUTES);
    return state === 'locked';
  }
}

/** What the rest of the app may know of it. */
export interface ScreenOfApp {
  looks: Pick<Looks, 'unlock' | 'findInFront' | 'shoot' | 'firstBare' | 'drawOn'>;
  /** What the system lets the app see. */
  sees: Eyes['sees'];
  /** Null where nothing can move the mouse. `touched`: somebody else is at the mouse or the keyboard. */
  hands: (deps: { touched: () => void }) => Hands | null;
  /** The stop keys, the lock of the screen, the sleep, the user ending the program that sees, or a switch turned off: only that last one is `isTurnedOff`. Answers how to hear of it no longer. */
  onStop: (listener: (isTurnedOff: boolean) => void) => () => void;
  /** All that keeps a yes safe is there while this says so, or any other that was given here. `acts`: it uses the mouse and the keyboard, so nothing is drawn meanwhile. What it answers is called when that may have changed. */
  holdKeysWhile: (isUsed: () => boolean, how?: { acts?: boolean }) => () => void;
  /** As the user reads them; null when another program has them. */
  stopKeys: () => string | null;
  /** Whether Axiboard holds these keys for itself now, for anything it does: the voice, the stop of the screen, or what comes after them. */
  isShortcut: (keys: Keys) => boolean;
  /** Where it cannot be told that the screen was locked, nothing that uses it should last long. */
  canTellLock: () => Promise<boolean>;
  /** The phones that may say yes to the screen, and what they sign. */
  signedYes: SignedYes;
  /** Whether there is such a phone. */
  canSign: () => Promise<boolean>;
}

export function createScreen(deps: ScreenDeps): ScreenOfApp {
  turnOffWhatIsNotHere(deps);
  const access = new ScreenAccess(deps);
  const {
    electron: { powerMonitor },
    sessionTools,
    addSink,
  } = deps;
  powerMonitor.on('lock-screen', access.stop);
  powerMonitor.on('suspend', access.stop);
  addSink((channel, args) => {
    access.hear(channel, args);
  });
  sessionTools.serveScreen(access.tools);
  return access.forApp();
}
