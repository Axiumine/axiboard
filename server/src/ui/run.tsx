// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the program: the command line, the engine, the screen, and the way out.
import type { CliRenderer, CliRendererConfig } from '@opentui/core';
import { createRoot } from '@opentui/react';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Engine } from '../link/link';
import { inSession } from '../link/window-wire';
import { alertTeller, tellAlerts } from './alerts';
import { App, createAppHosts } from './app';
import type { AppHosts } from './app-types';
import { INSIDE_SESSION, parseArgs, sayYes, terminalProblem, USAGE, type Asked } from './cli';
import type { ViewDefinition } from './contract';
import { createFrameGuard } from './frame-guard';
import { messageOf } from './hooks';
import { HostContext } from './host';
import { openGiven } from './open-given';
import { firstPlace, keepLastPlace, placeUnder } from './last-place';
import { createLifecycle, type Lifecycle, type ProcessLike } from './lifecycle';
import { guardOutput, openLog, type Output } from './output-guard';
import { PicturesOff } from './picture';
import { createPreferences, type Preferences } from './preferences';
import { askedToRestart, becomeNew, type Replaceable } from './restart';
import { createShellStores, flushStores, type ShellStores } from './shell-stores';
import { offeredViews } from './tabs-model';
import { askInto } from './window-ask';

export interface Program extends ProcessLike, Output, Pick<Replaceable, 'argv' | 'execve'> {
  readonly env: NodeJS.ProcessEnv;
  readonly arch: string;
  readonly stdin: { readonly isTTY?: boolean | undefined; on: (event: 'error' | 'end', listener: () => void) => unknown };
  readonly stdout: Output['stdout'] & { readonly isTTY?: boolean | undefined; write: (text: string) => boolean };
  readonly stderr: Output['stderr'] & { write: (text: string) => boolean };
}

export interface RunDeps {
  readonly proc: Program;
  readonly version: string;
  readonly startEngine: () => Promise<Engine>;
  /** The engine of a second window: that of the Axiboard Server that runs on the data folder, once it lets it in. */
  readonly attach: (dataDir: string, version: string, asked: (code: string) => void) => Promise<Engine>;
  readonly createRenderer: (config: CliRendererConfig) => Promise<CliRenderer>;
  readonly views: readonly ViewDefinition[];
  /** The prefix of the tmux around the program, null outside one (engine/tmux-prefix.ts). */
  readonly outerPrefix?: (env: NodeJS.ProcessEnv) => Promise<string | null>;
}

export const RENDERER: CliRendererConfig = {
  // The keys are the sessions': the shell quits with its own, and the signals are handled here.
  exitOnCtrlC: false,
  exitSignals: [],
  consoleMode: 'disabled',
  openConsoleOnError: false,
  screenMode: 'alternate-screen',
  // The shell says what has the keyboard: a click on a box must not take it from a field.
  autoFocus: false,
  // A key's echo waits for the next frame.
  targetFps: 60,
  maxFps: 90,
};

/** Answers the exit code when there is nothing to start, after saying why. */
function answered({ proc, version }: RunDeps, asked: Asked): number | null {
  if (asked.kind === 'wrong') {
    proc.stderr.write(`Unknown argument: ${asked.argument}\n\n${USAGE}`);
    return 2;
  }
  if (asked.kind === 'help' || asked.kind === 'version') {
    proc.stdout.write(asked.kind === 'help' ? USAGE : `${version}\n`);
    return 0;
  }
  const missing = asked.kind === 'run' ? asked.files?.find((file) => !fs.existsSync(file)) : undefined;
  if (missing !== undefined) {
    proc.stderr.write(`Unknown argument: ${missing} (and no file is there)\n\n${USAGE}`);
    return 2;
  }
  const problem = terminalProblem({ term: proc.env['TERM'], input: proc.stdin.isTTY, output: proc.stdout.isTTY });
  if (problem === null) return null;
  proc.stderr.write(`${problem}\n`);
  return 1;
}

/** What a restart into a new version needs: this process, with what it was started with. */
interface Leaving {
  readonly proc: Program;
  readonly env: NodeJS.ProcessEnv;
  readonly lifecycle: Lifecycle;
  /** The prefix of the tmux around the program (host.ts). */
  readonly outerKey: string | null;
}

/** Restarts into a new version when the engine asks: the screen is given back and the engine stops first. */
function followRestarts(engine: Engine, hosts: AppHosts, { proc, env, lifecycle }: Pick<Leaving, 'proc' | 'env' | 'lifecycle'>): (() => void) | undefined {
  return engine.onRestart?.((asked) => {
    void askedToRestart(asked, hosts).then((restart) => {
      if (!restart) return;
      lifecycle.parts.last = () => becomeNew(proc, env, restart);
      void lifecycle.shutdown(0);
    });
  });
}

/** The hosts of the interface, on the place it was left: an editor is opened over its list of files. */
function hostsWhereLeft(views: readonly ViewDefinition[], stores: ShellStores, preferences: Preferences): AppHosts {
  const left = firstPlace(views, preferences);
  const under = placeUnder(views, left);
  const hosts = createAppHosts(views, stores, under ?? left);
  if (under) hosts.navigation.navigation.open(left.viewId, left.target);
  return hosts;
}

async function draw(deps: RunDeps, engine: Engine, { lifecycle, proc, env, outerKey }: Leaving): Promise<AppHosts> {
  const frames = createFrameGuard();
  const log = frames.watch(openLog(path.join(engine.dataDir, 'server', 'logs', 'interface.log')));
  // From the moment it makes a renderer, OpenTUI writes Node's warnings to stderr: the log takes them.
  const giveErrors = guardOutput([deps.proc.stderr], log);
  lifecycle.parts.restore = giveErrors;
  const renderer = await deps.createRenderer(RENDERER);
  // Before stdout is guarded: the bell of an alert is written past the guard.
  const stopAlerts = tellAlerts(engine, renderer, deps.proc.stdout, deps.proc.env);
  const ring = alertTeller(renderer, deps.proc.stdout, deps.proc.env);
  // OpenTUI has its own way to stdout by now: whatever else writes goes to the log.
  const giveOutput = guardOutput([deps.proc.stdout], log);
  const root = createRoot(renderer);
  const views = offeredViews(deps.views, (method) => engine.link.has(method));
  const stores = createShellStores(path.join(engine.dataDir, 'server'), engine.link.second);
  // A second window does not open where the first is: it would take the size of that session from under it.
  const hosts = hostsWhereLeft(views, stores, engine.link.second ? createPreferences(null) : stores.preferences);
  frames.follow(renderer, (text) => hosts.dialogs.dialogs.notice(text, 'error'));
  keepLastPlace(hosts.navigation, views, stores.preferences);
  const stopRestarts = followRestarts(engine, hosts, { proc, env, lifecycle });
  const stopAsks = engine.onWindowAsk?.(askInto(hosts.windows));
  lifecycle.parts.restore = async () => {
    stopAsks?.();
    stopRestarts?.();
    stopAlerts();
    // Unmounting first lets the views go of what they hold, as the terminals they are attached to.
    root.unmount();
    // What was just written is on disk before the program ends.
    flushStores(stores);
    renderer.destroy();
    await renderer.closed;
    giveOutput();
    giveErrors();
  };
  root.render(
    <PicturesOff.Provider value={frames.picturesOff}>
      <HostContext.Provider value={{ dataDir: engine.dataDir, ring, outerKey }}>
        <App link={engine.link} views={views} hosts={hosts} quit={() => void lifecycle.shutdown(0)} />
      </HostContext.Provider>
    </PicturesOff.Provider>,
  );
  return hosts;
}

/** Takes away the line that says the program is starting: it must not be what the shell shows after the program. */
const eraseLine = (proc: Program): void => {
  proc.stdout.write('\r\u001b[2K');
};

/**
 * What was warned as the program's parts were loaded (Node says that FFI is experimental) is told on the next tick. It is
 * let out here, to Node's own listener, which keeps to what the launcher turned off: the engine takes that listener away,
 * and the renderer adds its own, and both would write it in their logs.
 */
const earlyWarnings = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/** A second window ends with the first, and says it once the terminal is given back. */
function followFirst(engine: Engine, lifecycle: Lifecycle, proc: Program): void {
  let ended = false;
  lifecycle.parts.stop = async () => {
    await engine.stop();
    if (ended) proc.stderr.write('The first window of Axiboard Server ended: this one closed.\n');
  };
  engine.onEnd?.(() => {
    ended = true;
    void lifecycle.shutdown(0);
  });
}

/** The data folder, as db.ts names it: a second window has no engine to ask. */
function dataDirOf(env: NodeJS.ProcessEnv): string {
  const named = env['AXIBOARD_DATA_DIR'];
  return named ? path.resolve(named) : path.join(os.homedir(), '.axiboard');
}

/** A second window has no engine, so it does here what the engine does for the first. */
function attached({ proc, attach, version }: RunDeps): Promise<Engine> {
  if (inSession(proc.env)) return Promise.reject(new Error(INSIDE_SESSION));
  // Left alone, Node answers it by opening its inspector to every program of the computer.
  proc.on('SIGUSR1', () => undefined);
  return attach(dataDirOf(proc.env), version, (code) => {
    eraseLine(proc);
    proc.stdout.write(sayYes(code));
  });
}

/** The files named on the command line open in the editor, and join the Opened files list. */
function openNamed({ link }: Engine, { dialogs, navigation }: AppHosts, asked: Asked): void {
  if (asked.kind !== 'run' || !asked.files) return;
  const paths = asked.files.map((file) => path.resolve(file));
  void openGiven({ link, dialogs: dialogs.dialogs, navigation: navigation.navigation }, paths);
}

export async function run(deps: RunDeps): Promise<void> {
  const { proc } = deps;
  const asked = parseArgs(proc.argv.slice(2));
  const code = answered(deps, asked);
  if (code !== null) {
    proc.exit(code);
    return;
  }
  // Before the engine changes it: a restart starts the program as it was started.
  const env = { ...proc.env };
  // Asked before anything is taken: a signal during the wait then has nothing to give back.
  const outerKey = deps.outerPrefix ? await deps.outerPrefix(env) : null;
  const lifecycle = createLifecycle(proc);
  lifecycle.listen();
  // A terminal that is gone (its window closed, the connection lost) may say so only by failing to be read.
  for (const event of ['error', 'end'] as const) proc.stdin.on(event, () => void lifecycle.shutdown(0));
  // With no new line: it is erased once there is something else to show, however the start ends.
  proc.stdout.write('Axiboard Server is starting…');
  lifecycle.parts.restore = () => eraseLine(proc);
  try {
    await earlyWarnings();
    const engine = await (asked.kind === 'attach' ? attached(deps) : deps.startEngine());
    followFirst(engine, lifecycle, proc);
    eraseLine(proc);
    const hosts = await draw(deps, engine, { lifecycle, proc, env, outerKey });
    openNamed(engine, hosts, asked);
    lifecycle.parts.report = (error) => {
      // console goes to the log: the guard of stderr takes it.
      console.error(error);
      hosts.dialogs.dialogs.notice(`Something went wrong: ${messageOf(error)}`, 'error');
    };
  } catch (error) {
    await lifecycle.parts.restore();
    proc.stderr.write(`${messageOf(error)}\n`);
    await lifecycle.shutdown(1);
  }
}
