// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's utilityProcess, for the one helper a server runs: the dictation engine (src/workers/speech-engine.ts), which a
// paired phone's dictation needs. It is a process of the carried Node, and every other helper is refused. Its messages keep
// their types ('advanced'), so the audio stays a Float32Array, and nothing it writes reaches the screen.
import { fork } from 'node:child_process';
import type { ChildProcess, ForkOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { app } from './app';
import { notOnAServer } from './lenient';

const SERVED = 'Axiboard Dictation';

export interface HelperDeps {
  /** utility-host, the script that loads the helper's own file. */
  host: () => string;
  execPath: string;
  execArgv: string[];
  env: NodeJS.ProcessEnv;
  fork: (file: string, args: string[], options: ForkOptions) => ChildProcess;
}

/** No library of the dictation but the one the program carries, and no option of Node meant for the program itself. */
function helperEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = { ...env };
  delete kept['TRANSCRIBE_LIBRARY'];
  delete kept['NODE_OPTIONS'];
  return kept;
}

/**
 * What src/main uses of Electron's UtilityProcess: `message` and `exit` events, postMessage and kill. As Electron's, it
 * ends with the app.
 */
class HelperProcess extends EventEmitter {
  private readonly child: ChildProcess;
  private gone = false;
  private readonly quit = (): void => {
    this.kill();
  };

  constructor(child: ChildProcess) {
    super();
    this.child = child;
    app.on('quit', this.quit);
    child.on('message', (message) => this.emit('message', message));
    child.on('exit', (code) => {
      this.leave(code);
    });
    // One that did not start says no 'exit'. A message that did not go is nothing to do: the exit follows.
    child.on('error', () => {
      if (child.pid === undefined) this.leave(null);
    });
  }

  postMessage(message: object): void {
    if (this.child.connected) this.child.send(message);
  }

  kill(): boolean {
    return this.child.kill();
  }

  private leave(code: number | null): void {
    if (this.gone) return;
    this.gone = true;
    app.off('quit', this.quit);
    this.emit('exit', code);
  }
}

export function utilityProcessOn(deps: HelperDeps): { fork: (file: string, args?: string[], options?: { serviceName?: string }) => HelperProcess } {
  return {
    fork: (file, args = [], options = {}) => {
      if (options.serviceName !== SERVED) throw notOnAServer('A helper process');
      const how: ForkOptions = { execPath: deps.execPath, execArgv: deps.execArgv, env: helperEnv(deps.env), serialization: 'advanced', stdio: ['ignore', 'ignore', 'ignore', 'ipc'] };
      return new HelperProcess(deps.fork(deps.host(), [file, ...args], how));
    },
  };
}

export const utilityProcess = utilityProcessOn({
  host: () => path.join(app.getAppPath(), 'out', 'main', 'utility-host.js'),
  execPath: process.execPath,
  // As the program's launcher: no signal opens the inspector.
  execArgv: ['--disable-sigusr1'],
  env: process.env,
  fork,
});
