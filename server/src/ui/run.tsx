// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the program: the command line, the engine, the screen, and the way out.
import type { CliRenderer, CliRendererConfig } from '@opentui/core';
import { createRoot } from '@opentui/react';
import path from 'node:path';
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
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly stdin: { readonly isTTY?: boolean | undefined };
  readonly stdout: Output['stdout'] & { readonly isTTY?: boolean | undefined; write: (text: string) => boolean };
  readonly stderr: Output['stderr'] & { write: (text: string) => boolean };
}

export interface RunDeps {
  readonly proc: Program;
  readonly version: string;
  readonly startEngine: () => Promise<Engine>;
  readonly createRenderer: (config: CliRendererConfig) => Promise<CliRenderer>;
  readonly views: readonly ViewDefinition[];
}

export const RENDERER: CliRendererConfig = {
  // The keys are the sessions': the shell quits with its own, and the signals are handled here.
  exitOnCtrlC: false,
  exitSignals: [],
  consoleMode: 'disabled',
  openConsoleOnError: false,
  screenMode: 'alternate-screen',
};

/** Answers the exit code when there is nothing to start. */
function answered({ proc, version }: RunDeps): number | null {
  const asked = parseArgs(proc.argv.slice(2));
  if (asked.kind === 'help') return (proc.stdout.write(USAGE), 0);
  if (asked.kind === 'version') return (proc.stdout.write(`${version}\n`), 0);
  if (asked.kind === 'wrong') return (proc.stderr.write(`Unknown argument: ${asked.argument}\n\n${USAGE}`), 2);
  const problem = terminalProblem({ term: proc.env['TERM'], input: proc.stdin.isTTY, output: proc.stdout.isTTY });
  return problem === null ? null : (proc.stderr.write(`${problem}\n`), 1);
}

async function draw(deps: RunDeps, engine: Engine, lifecycle: Lifecycle): Promise<AppHosts> {
  const renderer = await deps.createRenderer(RENDERER);
  // OpenTUI has its own way to stdout by now: whatever else writes goes to the log.
  const giveBack = guardOutput(deps.proc, openLog(path.join(engine.dataDir, 'server', 'logs', 'interface.log')));
  const root = createRoot(renderer);
  lifecycle.parts.restore = async () => {
    // Unmounting first lets the views go of what they hold, as the terminals they are attached to.
    root.unmount();
    renderer.destroy();
    await renderer.closed;
    giveBack();
  };
  const views = offeredViews(deps.views, engine.link.has);
  const hosts = createAppHosts(views);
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

export async function run(deps: RunDeps): Promise<void> {
  const { proc } = deps;
  const code = answered(deps);
  if (code !== null) return proc.exit(code);
  const lifecycle = createLifecycle(proc);
  lifecycle.listen();
  proc.stdout.write('Axiboard Server is starting…\n');
  try {
    const engine = await deps.startEngine();
    lifecycle.parts.stop = () => engine.stop();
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
