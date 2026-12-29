// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Nothing of the engine on the screen: the log goes to its file alone, and Node's warnings go there too.
import type { EngineLog } from './desktop.cjs';

export function logToFile(log: EngineLog, file: string, proc: Pick<NodeJS.Process, 'on' | 'removeAllListeners'> = process): void {
  log.transports.file.resolvePathFn = () => file;
  // main.ts sets the console's level after this: what writes is taken away instead.
  log.transports.console.writeFn = () => undefined;
  // Node's own listener prints them to stderr.
  proc.removeAllListeners('warning');
  proc.on('warning', (warning) => log.warn('[node]', warning));
}
