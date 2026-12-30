// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the program: the command line, the engine, the screen, and the way out.
import type { CliRenderer, CliRendererConfig } from '@opentui/core';
import { createRoot } from '@opentui/react';
import path from 'node:path';
import type { WatchOptions } from '../engine/updates';
import type { Engine } from '../link/link';
import { App, createAppHosts } from './app';
import type { AppHosts } from './app-types';
import { parseArgs, terminalProblem, USAGE } from './cli';
import type { ViewDefinition } from './contract';
import { messageOf } from './hooks';
import { createLifecycle, type Lifecycle, type ProcessLike } from './lifecycle';
import { guardOutput, openLog, type Output } from './output-guard';
import { preferencesFile, readPrefix, writePrefix } from './preferences';
import { offeredViews } from './tabs-model';

export interface Program extends ProcessLike, Output {
  readonly argv: readonly string[];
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
  readonly createRenderer: (config: CliRendererConfig) => Promise<CliRenderer>;
  readonly views: readonly ViewDefinition[];
  /** Looks for newer versions (engine/updates.ts); answers how to stop. */
  readonly watchUpdates: (options: WatchOptions) => () => void;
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
function answered({ proc, version }: RunDeps): number | null {
  const asked = parseArgs(proc.argv.slice(2));
  if (asked.kind === 'wrong') {
    proc.stderr.write(`Unknown argument: ${asked.argument}\n\n${USAGE}`);
    return 2;
  }
  if (asked.kind !== 'run') {
    proc.stdout.write(asked.kind === 'help' ? USAGE : `${version}\n`);
    return 0;
  }
  const problem = terminalProblem({ term: proc.env['TERM'], input: proc.stdin.isTTY, output: proc.stdout.isTTY });
  if (problem === null) return null;
  proc.stderr.write(`${problem}\n`);
  return 1;
}

/** Tells of a newer version while the interface is up. Answers how to stop looking. */
function followUpdates({ watchUpdates, proc }: RunDeps, engine: Engine, hosts: AppHosts): () => void {
  return watchUpdates({
    current: engine.version,
    env: proc.env,
    arch: proc.arch,
    tell: (notice) => {
      hosts.update.set(() => notice);
      hosts.dialogs.dialogs.notice(`Axiboard Server ${notice.version} is out: the status line says how to have it`);
    },
  });
}

async function draw(deps: RunDeps, engine: Engine, lifecycle: Lifecycle): Promise<AppHosts> {
  const log = openLog(path.join(engine.dataDir, 'server', 'logs', 'interface.log'));
  // From the moment it makes a renderer, OpenTUI writes Node's warnings to stderr: the log takes them.
  const giveErrors = guardOutput([deps.proc.stderr], log);
  lifecycle.parts.restore = giveErrors;
  const renderer = await deps.createRenderer(RENDERER);
  // OpenTUI has its own way to stdout by now: whatever else writes goes to the log.
  const giveOutput = guardOutput([deps.proc.stdout], log);
  const root = createRoot(renderer);
  const views = offeredViews(deps.views, (method) => engine.link.has(method));
  const hosts = createAppHosts(views);
  const stopUpdates = followUpdates(deps, engine, hosts);
  lifecycle.parts.restore = async () => {
    stopUpdates();
    // Unmounting first lets the views go of what they hold, as the terminals they are attached to.
    root.unmount();
    renderer.destroy();
    await renderer.closed;
    giveOutput();
    giveErrors();
  };
  const preferences = preferencesFile(engine.dataDir);
  let prefix = readPrefix(preferences);
  const render = (): void => {
    root.render(
      <App
        link={engine.link}
        views={views}
        hosts={hosts}
        prefixKey={prefix}
        savePrefix={(key) => {
          writePrefix(preferences, key);
          prefix = key;
          render();
        }}
        quit={() => void lifecycle.shutdown(0)}
      />,
    );
  };
  renderer.setTerminalTitle('Axiboard Server');
  render();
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

export async function run(deps: RunDeps): Promise<void> {
  const { proc } = deps;
  const code = answered(deps);
  if (code !== null) {
    proc.exit(code);
    return;
  }
  const lifecycle = createLifecycle(proc);
  lifecycle.listen();
  // A terminal that is gone (its window closed, the connection lost) may say so only by failing to be read.
  for (const event of ['error', 'end'] as const) proc.stdin.on(event, () => void lifecycle.shutdown(0));
  // With no new line: it is erased once there is something else to show, however the start ends.
  proc.stdout.write('Axiboard Server is starting…');
  lifecycle.parts.restore = () => eraseLine(proc);
  try {
    await earlyWarnings();
    const engine = await deps.startEngine();
    lifecycle.parts.stop = () => engine.stop();
    eraseLine(proc);
    const hosts = await draw(deps, engine, lifecycle);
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
