// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing of the engine on the screen: the log goes to its file alone, and Node's warnings go there too.
import type { EngineLog } from './desktop.cjs';

export function logToFile(log: EngineLog, file: string, proc: Pick<NodeJS.Process, 'on' | 'removeAllListeners'> = process): void {
  // electron-log names the app by a package.json near the program or the folder it was started in, and writes nothing at
  // all when there is none: a server is started anywhere.
  log.transports.file.setAppName('axiboard-server');
  log.transports.file.resolvePathFn = () => file;
  // main.ts sets the console's level after this: what writes is taken away instead.
  log.transports.console.writeFn = () => undefined;
  // Node's own listener prints them to stderr.
  proc.removeAllListeners('warning');
  proc.on('warning', (warning) => log.warn('[node]', warning));
}
