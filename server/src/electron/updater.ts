// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in for `electron-updater`, for what src/main/app-updates.ts uses of it: it says there is a new version and,
// only when asked, downloads it and restarts into it. A copy that install-server.sh installed gets it from inside
// (engine/self-update.ts). A deb, a container, a copy unpacked elsewhere and one run as root are told of it, with the
// command that installs it.
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import type { UpdateStep } from '../../../src/common/ipc/updater-api';
import { STALL_MS, discard, downloadRelease, ghOf, installRelease, installedByScript, isCurrent, provenance, runProgram, sweepLeft, type Installed, type Run } from '../engine/self-update';
import { goBackCommand, imageExists, installKind, isNewer, latestVersion, updateCommand, type InstallKind } from '../engine/updates';
import type { Restart, RestartAsk } from '../link/link';
import { app } from './app';

export interface UpdaterParts {
  readonly env: NodeJS.ProcessEnv;
  readonly arch: string;
  /** The version that runs. */
  readonly version: () => string;
  readonly home: () => string;
  readonly uid: () => number;
  readonly fetch: typeof fetch;
  readonly run: Run;
  readonly gh: typeof ghOf;
  /** Called with what to do as the program ends. */
  readonly atExit: (done: () => void) => void;
}

/** A new version that waits for the restart. `file` is null when it is installed already. */
interface Ready {
  readonly version: string;
  readonly file: string | null;
  readonly details: string;
  /** What is asked before it is installed, when its build provenance could not be checked for the network. */
  readonly unchecked?: string;
}

export class ServerUpdater extends EventEmitter {
  /** Set by AppUpdates, which asks for each step by itself. */
  logger: unknown = null;
  autoDownload = false;
  autoInstallOnAppQuit = false;
  private readonly parts: UpdaterParts;
  private latest: string | null = null;
  private ready: Ready | null = null;
  /** Of the download, or its check, that is under way. */
  private stopping: AbortController | null = null;

  constructor(parts: UpdaterParts) {
    super();
    this.parts = parts;
    const place = this.place();
    // What a program that was killed left of its download.
    if (place) sweepLeft(place.base);
    // A download nobody installed does not stay on the disk: one under way stops, and gh with it.
    parts.atExit(() => {
      this.stopDownload();
      if (this.ready?.file) discard(this.ready.file);
    });
  }

  /** Gives up the download, or the check of it: the version is offered again. */
  readonly stopDownload = (): void => {
    this.stopping?.abort();
  };

  /** Hears what electron-updater has no event for (src/main/app-updates.ts, UpdaterState.step). */
  readonly onStep = (listener: (step?: UpdateStep) => void): void => {
    this.on('step', listener);
  };

  /** Only an installed copy looks for new versions: one run from its sources has none. */
  isUpdaterActive(): boolean {
    return installKind(this.parts.env) !== null;
  }

  /** Whether this copy gets a new version from inside (src/main/app-updates.ts, mayBeReplaced). */
  get replaceable(): boolean {
    return this.place() !== null;
  }

  /** Hears the restart that was asked for, which the window with the screen does. Answers how to stop. */
  readonly onRestart = (listener: (asked: RestartAsk) => void): (() => void) => {
    this.on('restart-asked', listener);
    return () => {
      this.off('restart-asked', listener);
    };
  };

  async checkForUpdates(): Promise<void> {
    this.emit('checking-for-update');
    const version = await latestVersion(this.parts.fetch);
    if (version === null) {
      this.fail(new Error('GitHub did not answer.'));
      return;
    }
    const kind = installKind(this.parts.env);
    // A container is told once there is an image to pull: asked again at the next check.
    const out = isNewer(version, this.parts.version()) && (kind !== 'docker' || (await imageExists(version, this.parts.fetch)));
    if (!out) {
      this.emit('update-not-available', { version });
      return;
    }
    this.latest = version;
    this.offer(version);
  }

  async downloadUpdate(): Promise<void> {
    const stopping = new AbortController();
    this.stopping = stopping;
    try {
      this.ready = await this.get(stopping.signal);
      this.announce(this.ready);
    } catch (error) {
      // Given up on purpose: nothing failed.
      if (stopping.signal.aborted) this.offer(String(this.latest));
      else this.fail(error);
    } finally {
      this.stopping = null;
    }
  }

  /** The restart into the downloaded version: the window with the screen is asked to do it. */
  quitAndInstall(): void {
    const { ready } = this;
    if (!ready) return;
    const unchecked = ready.unchecked === undefined ? {} : { unchecked: ready.unchecked };
    const asked: RestartAsk = { version: ready.version, ...unchecked, install: () => this.install(ready), stay: () => this.announce(ready) };
    // Until the window has its answers nothing is being installed.
    this.step('asking');
    this.emit('restart-asked', asked);
  }

  private offer(version: string): void {
    this.emit('update-available', { version, ...this.howTo(installKind(this.parts.env), version) });
  }

  private step(step?: UpdateStep): void {
    this.emit('step', step);
  }

  /** What a copy that cannot install it says to run: nothing where it can. */
  private howTo(kind: InstallKind | null, version: string): { details?: string } {
    return kind === null || this.replaceable ? {} : { details: updateCommand(kind, version, this.parts.arch) };
  }

  private place(): Installed | null {
    const { env, home, uid } = this.parts;
    return installedByScript(env, home(), uid());
  }

  private announce({ version, details }: Ready): void {
    this.emit('update-downloaded', { version, details });
  }

  private fail(error: unknown): void {
    this.emit('error', error);
  }

  private async get(stop: AbortSignal): Promise<Ready> {
    const place = this.place();
    const version = this.latest;
    if (!place || version === null) throw new Error('This copy does not install new versions by itself.');
    const back = `If the new version does not start, this goes back:\n${goBackCommand(place.root, this.parts.home())}`;
    if (isCurrent(place.base, version)) return { version, file: null, details: `It is installed already: the restart starts it.\n\n${back}` };
    const net = { fetch: this.parts.fetch, stallMs: STALL_MS, stop };
    const file = await downloadRelease({ version, arch: this.parts.arch, base: place.base }, net, (percent) => this.emit('download-progress', { percent }));
    try {
      const { said, ask } = await this.origin(file, place, stop);
      // Given up meanwhile: what gh said of it counts for nothing.
      stop.throwIfAborted();
      return { version, file, details: `Download checked: its SHA-256 is the release's. ${said}\n\n${back}`, ...(ask === undefined ? {} : { unchecked: ask }) };
    } catch (error) {
      discard(file);
      throw error;
    }
  }

  /** What gh says of where the file comes from. */
  private origin(file: string, { root }: Installed, stop: AbortSignal): ReturnType<typeof provenance> {
    const { env, run } = this.parts;
    const gh = this.parts.gh(env, root);
    if (gh !== null) this.step('checking');
    return provenance(file, gh, { run, env, stop });
  }

  /** Puts it in place; null when it could not, which the update's state then says. */
  private async install({ version, file }: Ready): Promise<Restart | null> {
    this.step();
    const place = this.place();
    try {
      if (!place) return this.notInstalled(new Error('This copy is no longer where install-server.sh put it.'));
      if (file !== null) await installRelease(file, place, this.parts);
      return { version, launcher: path.join(place.base, 'current', 'bin', 'axiboard-server'), goBack: goBackCommand(place.root, this.parts.home()) };
    } catch (error) {
      return this.notInstalled(error);
    } finally {
      if (file !== null) discard(file);
    }
  }

  private notInstalled(error: unknown): null {
    this.ready = null;
    this.fail(error);
    return null;
  }
}

export const autoUpdater = new ServerUpdater({
  env: process.env,
  arch: process.arch,
  version: () => app.getVersion(),
  home: os.homedir,
  // Not os.userInfo(): it throws for a user the system has no name for, as a container may be run with.
  uid: () => Number(process.getuid?.()),
  fetch: (...args) => fetch(...args),
  run: runProgram,
  gh: ghOf,
  atExit: (done) => process.once('exit', done),
});
