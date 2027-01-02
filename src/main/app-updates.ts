// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's own updates, from one release on GitHub to the next, through electron-updater. It looks for a new version
// by itself and says so; it downloads it, and restarts into it, only when the user asks (Settings › Application, and the
// toast). One state says where it is, for every window (updater-api.d.ts).
//
// On macOS the system's updater (Squirrel) takes a new app only when it satisfies the designated requirement of the running
// one: a release is signed with the Developer ID of Axiboard's team, which the requirement names (scripts/sign-mac.mjs). A
// build signed ad hoc is another app to it each time: such a copy says there is a new version and opens its page. 1.20.1 is
// the first published version that accepts a Developer ID update (its designated requirement also names the team). A copy of 1.20.0
// (only builds made by hand) or of 1.19.0 or older, signed with the certificate of Axiboard's own, finds the first Developer
// ID version not signed as it is: Squirrel refuses it ("code signature ... did not pass validation", said by PROBLEMS below)
// and that one is installed by hand.
import cp from 'child_process';
import fs from 'fs';
import path from 'path';
import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron';
import type { AppUpdater } from 'electron-updater';
import type { UpdateStep, UpdaterState } from '../common/ipc/updater-api';
import { releasePage } from '../common/repository';
import { isTestPackage } from './test-package';

const FIRST_CHECK_MS = 5000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const LONGEST_PROBLEM = 200;

const PROBLEMS: readonly (readonly [RegExp, string])[] = [
  [/net::ERR_|ENOTFOUND|ETIMEDOUT|ECONN/, 'GitHub did not answer.'],
  [/read-only volume/i, 'Move Axiboard to the Applications folder, open it from there and try again.'],
  [/code signature/i, 'The download is not signed as this app is: it was not installed.'],
  [/checksum mismatch/i, 'The download is damaged: it was not installed.'],
];

/** Why a step failed, in words to show: the updater's own first line when there are no better ones. */
export function updateProblem(message: string): string {
  const known = PROBLEMS.find(([pattern]) => pattern.test(message));
  return known ? known[1] : message.split('\n', 1).join('').slice(0, LONGEST_PROBLEM);
}

function loadUpdater(): AppUpdater {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: a copy that does not update never loads it
  return (require('electron-updater') as typeof import('electron-updater')).autoUpdater;
}

interface Copy {
  packaged: boolean;
  env: NodeJS.ProcessEnv;
  execPath: string;
  resourcesPath: string;
}

/**
 * electron-updater for this copy of the app, or null when it does not update: run from its source, a test package (the
 * next release is the production app, not its own), built without a feed, or switched off with AXIBOARD_UPDATES=off.
 * FORCE_UPDATER=1 tries it in a copy that has none; from the source it reads dev-app-update.yml.
 */
export function findUpdater({ packaged, env, execPath, resourcesPath }: Copy, load: () => AppUpdater = loadUpdater): AppUpdater | null {
  const released = packaged && env.AXIBOARD_UPDATES !== 'off' && !isTestPackage(execPath) && fs.existsSync(path.join(resourcesPath, 'app-update.yml'));
  if (!released && !env.FORCE_UPDATER) return null;
  const updater = load();
  if (!packaged) updater.forceDevUpdateConfig = true;
  return updater.isUpdaterActive() ? updater : null;
}

type ExecFile = (file: string, args: string[], options: { timeout: number }, done: (err: Error | null, stdout: string, stderr: string) => void) => unknown;

/** Whether the Mac app at `execPath` is signed with a certificate, not ad hoc. */
export function hasCertificate(execPath: string, execFile: ExecFile = cp.execFile): Promise<boolean> {
  const bundle = path.resolve(execPath, '../../..');
  return new Promise((resolve) => {
    execFile('/usr/bin/codesign', ['-dv', bundle], { timeout: 10_000 }, (err, _stdout, stderr) => {
      resolve(!err && !/^Signature=adhoc$/m.test(stderr));
    });
  });
}

/** Axiboard Server's stand-in also says which step a phase is at, which electron-updater has no event for. */
interface SaysSteps {
  onStep(listener: (step?: UpdateStep) => void): void;
}

function saysSteps(updater: object): updater is SaysSteps {
  return 'onStep' in updater && typeof updater.onStep === 'function';
}

/** Axiboard Server's stand-in for electron-updater says for itself that its copy cannot be replaced (`replaceable`). */
export function saysItCannot(updater: object | null): boolean {
  return updater !== null && 'replaceable' in updater && updater.replaceable === false;
}

export interface AppUpdatesDeps {
  /** electron-updater's, or null when this copy does not update (findUpdater). */
  updater: AppUpdater | null;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
  /** Tells every window. */
  emit(state: UpdaterState): void;
  /** Whether the system lets this copy be replaced by the next release. */
  replaceable(): Promise<boolean>;
  openPage(url: string): void;
  /** How many running sessions stop with the app: those herdr-core keeps do not. */
  runningInside(): number;
  ask(options: MessageBoxOptions): Promise<Pick<MessageBoxReturnValue, 'response'>>;
  /** Runs `install` once what is unsaved was settled; not at all when the user stays. */
  settle(install: () => void): Promise<void>;
}

export class AppUpdates {
  state: UpdaterState;
  private readonly deps: AppUpdatesDeps;

  constructor(deps: AppUpdatesDeps) {
    this.deps = deps;
    this.state = { mode: deps.updater ? 'auto' : 'off', phase: 'idle' };
    if (deps.updater) this.follow(deps.updater);
  }

  /** The checks the app makes by itself: after the launch, and while it stays open. */
  async start(): Promise<void> {
    if (!this.deps.updater) return;
    const check = (): void => {
      void this.check();
    };
    setTimeout(check, FIRST_CHECK_MS);
    setInterval(check, CHECK_EVERY_MS);
    if (!(await this.deps.replaceable())) this.tell({ ...this.state, mode: 'manual' });
  }

  async check(): Promise<void> {
    if (['downloading', 'ready', 'installing'].includes(this.state.phase)) return;
    await this.deps.updater?.checkForUpdates().catch(toldByItsEvent);
  }

  async download(): Promise<void> {
    const { mode, phase, version } = this.state;
    if (mode !== 'auto') this.deps.openPage(releasePage(version));
    else if (phase === 'available') {
      this.tell({ ...this.state, phase: 'downloading', percent: 0 });
      await this.deps.updater?.downloadUpdate().catch(toldByItsEvent);
    }
  }

  /** `asked`: a paired device has confirmed the restart itself, so the computer does not ask about the sessions that stop. */
  async install(asked = false): Promise<void> {
    if (this.state.phase !== 'ready' || !(asked || (await this.agreed()))) return;
    await this.deps.settle(() => {
      this.tell({ ...this.state, phase: 'installing' });
      try {
        // Without the installer's questions, then open again.
        this.deps.updater?.quitAndInstall(true, true);
      } catch (err) {
        // The app stays as it is: say why, not "installing" for good.
        const message = err instanceof Error ? err.message : String(err);
        this.deps.log.error('[updater]', message);
        this.tell({ ...this.state, phase: 'failed', problem: updateProblem(message) });
      }
    });
  }

  /** The quit that the install started did not go on (unsaved text kept the app open): the update waits to be installed again. */
  installStopped(): void {
    if (this.state.phase === 'installing') this.tell({ ...this.state, phase: 'ready' });
  }

  private async agreed(): Promise<boolean> {
    const running = this.deps.runningInside();
    if (!running) return true;
    const { response } = await this.deps.ask({
      type: 'warning',
      buttons: ['Restart', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: `Restart and stop ${running} running session${running === 1 ? '' : 's'}?`,
      detail: 'They run inside Axiboard and stop with it.',
    });
    return response === 0;
  }

  private follow(updater: AppUpdater): void {
    const { log } = this.deps;
    updater.logger = { info: log.info.bind(log), warn: log.info.bind(log), error: log.info.bind(log) };
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    const at = (phase: UpdaterState['phase'], more: Partial<UpdaterState> = {}): void => {
      this.tell({ mode: this.state.mode, phase, ...more });
    };
    const known = (): Partial<UpdaterState> => (this.state.version ? { version: this.state.version } : {});
    updater.on('checking-for-update', () => {
      at('checking');
    });
    updater.on('update-not-available', () => {
      at('current');
    });
    updater.on('update-available', (info) => {
      at('available', { version: info.version, ...detailsOf(info) });
    });
    updater.on('download-progress', ({ percent }) => {
      at('downloading', { ...known(), percent });
    });
    updater.on('update-downloaded', (info) => {
      at('ready', { version: info.version, ...detailsOf(info) });
    });
    updater.on('error', (err: Error | null) => {
      const message = err?.message ?? 'Unknown error';
      log.error('[updater]', message);
      at('failed', { ...known(), problem: updateProblem(message) });
    });
    if (saysSteps(updater)) {
      updater.onStep((step) => {
        this.atStep(step);
      });
    }
  }

  /** The state as it is, at that step of its phase, or past it. */
  private atStep(step?: UpdateStep): void {
    const state = { ...this.state };
    delete state.step;
    this.tell(step ? { ...state, step } : state);
  }

  private tell(state: UpdaterState): void {
    if (state.phase !== 'downloading') this.deps.log.info('[updater]', state.phase, state.version ?? '');
    this.state = state;
    this.deps.emit(state);
  }
}

/** What Axiboard Server's stand-in says beside a version; electron-updater says nothing of the kind. */
function detailsOf(info: object): { details?: string } {
  return 'details' in info && typeof info.details === 'string' ? { details: info.details } : {};
}

/** A call that fails also sends an `error` event, which says why. */
function toldByItsEvent(): void {
  /* follow() */
}
