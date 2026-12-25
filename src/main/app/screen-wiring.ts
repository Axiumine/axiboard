// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking at the screen, put together with the app: the eyes of this system,
// what the user allowed, what is drawn, and the two tools a session has for it.
// All of it ends together (stop): with the keys, the lock of the screen, the
// sleep of the computer and the switch in the settings.

import type * as Electron from 'electron';
import { fieldsOf, isList } from '../../common/unknown-values';
import { page, worker } from '../app-paths';
import type { Sink } from '../broadcast';
import { LockWatch } from '../listening/lock-watch';
import type { DbModule } from '../main-types';
import { CONSENT_MINUTES, Consents, SHORT_MINUTES } from '../screen/consents';
import { Drawings } from '../screen/drawings';
import { lockState, type LockState, type ScreenLockDeps } from '../screen/lock';
import { SessionLookers } from '../screen/lookers';
import { Looks } from '../screen/looks';
import { ScreenTools } from '../screen/screen-tools';
import { StopKeys } from '../screen/stop-keys';
import { eyesFor, type EyesDeps } from '../screen/system-eyes';
import type { Eyes } from '../screen/eyes';
import { MacEyes } from '../screen/mac-eyes';
import { MacProgram, foundProgram, type MacProgramFound } from '../screen/mac-program';
import { WindowLister, type ListerChild } from '../screen/window-lister';
import type { SessionControlWiring } from './session-control-wiring';

export interface ScreenDeps extends Pick<EyesDeps, 'platform' | 'arch' | 'env'> {
  electron: Omit<EyesDeps['electron'], 'BrowserWindow'> & {
    BrowserWindow: EyesDeps['electron']['BrowserWindow'] & { getFocusedWindow(): Electron.BrowserWindow | null } & (new (options: Electron.BrowserWindowConstructorOptions) => Electron.BrowserWindow);
    globalShortcut: Pick<Electron.GlobalShortcut, 'register' | 'unregister'>;
    powerMonitor: ScreenLockDeps['powerMonitor'] & Pick<Electron.PowerMonitor, 'on'>;
    utilityProcess: { fork: (file: string, args: string[], options: { serviceName: string; stdio: 'ignore' }) => ListerChild };
  };
  sessionTools: Pick<SessionControlWiring, 'host' | 'serveScreen'>;
  db: Pick<DbModule, 'getMeta' | 'getCachedSessionInfo'> & { getSetting(key: 'global'): unknown };
  addSink: (sink: Sink) => unknown;
  run: ScreenLockDeps['run'];
  log: { error: (...args: unknown[]) => void };
  /** The plan on the voice's board waits for a yes. */
  isBoardAsking?: () => boolean;
  /** The program that sees the screen of a Mac; null when the app has none. */
  macProgram?: MacProgramFound | null;
}

class ScreenAccess {
  readonly tools: ScreenTools;
  private readonly deps: ScreenDeps;
  private readonly consents: Consents;
  private readonly drawings: Drawings;
  private readonly keys: StopKeys;
  private readonly looks: Looks;
  private readonly eyes: Eyes;
  private readonly watch: LockWatch;
  private readonly lockState: () => Promise<LockState>;

  constructor(deps: ScreenDeps) {
    this.deps = deps;
    const { platform, electron, sessionTools: { host }, db, log } = deps;
    this.keys = new StopKeys({
      platform, shortcuts: electron.globalShortcut, pressed: () => { this.stop(); }, isNeeded: () => this.consents.isAny || this.drawings.isShown,
    });
    this.consents = new Consents({ changed: () => { this.keys.follow(); this.watch.follow(platform === 'linux' && this.consents.isAny); } });
    this.drawings = new Drawings({ platform, BrowserWindow: electron.BrowserWindow, screen: electron.screen, page: page('annotations.html'), keys: this.keys });
    this.eyes = this.ofThisSystem();
    this.lockState = lockState({ platform, env: deps.env, powerMonitor: electron.powerMonitor, run: deps.run });
    this.watch = new LockWatch({ isLocked: () => this.isLockedMeanwhile(), onChange: () => { /* It ended all of it already. */ } });
    this.looks = new Looks({
      eyes: this.eyes, isOn: () => this.isOn(), isLocked: () => this.isLocked(), drawings: this.drawings, inFront: () => electron.BrowserWindow.getFocusedWindow()?.getBounds() ?? null,
      isAsking: () => host.app.confirmations().list().length > 0 || deps.isBoardAsking?.() === true,
    });
    const minutes = async (): Promise<number> => (await this.lockState() === 'unknown' ? SHORT_MINUTES : CONSENT_MINUTES);
    const lookers = new SessionLookers({ consents: this.consents, stopKeys: () => this.keys.name, minutes, app: host.app, settingsFor: host.settingsFor, liveState: host.liveState, db });
    this.tools = new ScreenTools({ looks: this.looks, lookers, isOn: () => this.isOn(), sees: this.eyes.sees, log });
  }

  /** Nothing is drawn, nothing that was seen is kept, what is going on ends, and nobody may look without a new yes. */
  readonly stop = (): void => {
    this.looks.stop();
    this.consents.endAll();
    this.eyes.close();
    this.keys.follow();
  };

  isOpenTo(sessionId: string): boolean {
    return this.consents.isOpenTo(sessionId);
  }

  hear(channel: string, [first, second]: unknown[]): void {
    if (channel === 'confirmations-changed' && isList(first) && first.length) this.looks.clearMarks();
    if (channel === 'global-settings-changed' && !this.isOn()) this.turnOff();
    if (channel === 'process-exited') this.forget(String(first));
    if (channel === 'session-detected' || channel === 'session-forked') this.rekey(String(first), String(second));
  }

  private turnOff(): void {
    this.stop();
    this.eyes.lock();
    this.looks.reopen();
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
  private isOn(): boolean {
    return fieldsOf(this.deps.db.getSetting('global')).agentsSeeScreen === true;
  }

  private ofThisSystem(): Eyes {
    const { platform, arch, env, electron, macProgram = platform === 'darwin' ? foundProgram() : null } = this.deps;
    if (macProgram) {
      const { name, start } = macProgram;
      return new MacEyes({ program: new MacProgram({ start, stopped: this.stop }), nativeImage: electron.nativeImage, name });
    }
    // What it prints goes nowhere: it knows the titles of the windows.
    const lister = new WindowLister({ fork: () => electron.utilityProcess.fork(worker('window-list'), [], { serviceName: 'Axiboard Windows', stdio: 'ignore' }) });
    return eyesFor({ platform, arch, env, electron, lister, aside: look => this.drawings.aside(look) });
  }

  /** On Linux nobody tells when the screen is locked, so it is asked for as long as there is a yes or a question for one, also when no session looks. */
  private async isLockedMeanwhile(): Promise<boolean> {
    if (this.consents.isAny) return this.isLocked();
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
  /** Whether this session, by the id it has now, may see something of the screen, or asks the user to: no phone writes in it meanwhile. */
  isOpenTo: (sessionId: string) => boolean;
}

export function createScreen(deps: ScreenDeps): ScreenOfApp {
  const access = new ScreenAccess(deps);
  const { electron: { powerMonitor }, sessionTools, addSink } = deps;
  powerMonitor.on('lock-screen', access.stop);
  powerMonitor.on('suspend', access.stop);
  addSink((channel, args) => { access.hear(channel, args); });
  sessionTools.serveScreen(access.tools);
  return { isOpenTo: id => access.isOpenTo(id) };
}
