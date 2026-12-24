// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking at the screen, put together with the app: the eyes of this system,
// what the user allowed, what is drawn, and the two tools a session has for it.
// All of it ends together (stop): with the keys, the lock of the screen, the
// sleep of the computer and the switch in the settings.

import type * as Electron from 'electron';
import { fieldsOf } from '../../common/unknown-values';
import { page, worker } from '../app-paths';
import type { Sink } from '../broadcast';
import type { DbModule } from '../main-types';
import { Consents } from '../screen/consents';
import { Drawings } from '../screen/drawings';
import { screenLock, type ScreenLockDeps } from '../screen/lock';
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
    BrowserWindow: EyesDeps['electron']['BrowserWindow'] & (new (options: Electron.BrowserWindowConstructorOptions) => Electron.BrowserWindow);
    globalShortcut: Pick<Electron.GlobalShortcut, 'register' | 'unregister'>;
    powerMonitor: ScreenLockDeps['powerMonitor'] & Pick<Electron.PowerMonitor, 'on'>;
    utilityProcess: { fork: (file: string, args: string[], options: { serviceName: string; stdio: 'ignore' }) => ListerChild };
  };
  sessionTools: Pick<SessionControlWiring, 'host' | 'serveScreen'>;
  db: Pick<DbModule, 'getMeta' | 'getCachedSessionInfo'> & { getSetting(key: 'global'): unknown };
  addSink: (sink: Sink) => unknown;
  run: ScreenLockDeps['run'];
  log: { error: (...args: unknown[]) => void };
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

  constructor(deps: ScreenDeps) {
    this.deps = deps;
    const { platform, electron, sessionTools: { host }, db, log } = deps;
    this.keys = new StopKeys({ platform, shortcuts: electron.globalShortcut, pressed: () => { this.stop(); } });
    this.consents = new Consents({ given: (until) => { this.keys.holdFor(until - Date.now()); } });
    this.drawings = new Drawings({ platform, BrowserWindow: electron.BrowserWindow, screen: electron.screen, page: page('annotations.html'), keys: this.keys });
    this.eyes = this.ofThisSystem();
    this.looks = new Looks({ eyes: this.eyes, isOn: () => this.isOn(), isLocked: this.lock(), drawings: this.drawings });
    const lookers = new SessionLookers({ consents: this.consents, stopKeys: () => this.keys.name, app: host.app, settingsFor: host.settingsFor, liveState: host.liveState, db });
    this.tools = new ScreenTools({ looks: this.looks, lookers, isOn: () => this.isOn(), sees: this.eyes.sees, log });
  }

  /** Nothing is drawn, nothing that was seen is kept, and nobody may look without a new yes. */
  readonly stop = (): void => {
    this.consents.endAll();
    this.eyes.close();
    this.looks.shots.clear();
    this.drawings.clear();
    this.keys.release();
  };

  hear(channel: string, [first, second]: unknown[]): void {
    if (channel === 'global-settings-changed' && !this.isOn()) this.stop();
    if (channel === 'process-exited') this.forget(String(first));
    if (channel === 'session-detected') this.rekey(String(first), String(second));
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

  /** On Linux nobody tells when the screen is locked: it may be found out only here. */
  private lock(): () => Promise<boolean> {
    const { platform, env, electron: { powerMonitor }, run } = this.deps;
    const isLocked = screenLock({ platform, env, powerMonitor, run });
    return async () => {
      const locked = await isLocked();
      if (locked) this.stop();
      return locked;
    };
  }
}

export function createScreen(deps: ScreenDeps): void {
  const access = new ScreenAccess(deps);
  const { electron: { powerMonitor }, sessionTools, addSink } = deps;
  powerMonitor.on('lock-screen', access.stop);
  powerMonitor.on('suspend', access.stop);
  addSink((channel, args) => { access.hear(channel, args); });
  sessionTools.serveScreen(access.tools);
}
