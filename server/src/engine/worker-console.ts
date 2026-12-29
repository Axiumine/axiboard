// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The `console` of the worker threads (scripts/build-engine.mjs injects it): a thread's console writes to the screen of the
// process, which is the interface's. It writes to the engine's log, of the data folder the threads have in their environment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { format } from 'node:util';
import { logFileOf } from './log-file';

/** The data folder, as src/main/db.ts names it. */
const dataDir = (): string => (process.env.AXIBOARD_DATA_DIR ? path.resolve(process.env.AXIBOARD_DATA_DIR) : path.join(os.homedir(), '.axiboard'));

const write =
  (level: string) =>
  (...data: unknown[]): void => {
    try {
      fs.appendFileSync(logFileOf(dataDir()), `[${new Date().toISOString()}] [${level}] [worker] ${format(...data)}\n`);
    } catch {
      /* no log folder: there is nowhere to say it */
    }
  };

const console = {
  log: write('info'),
  info: write('info'),
  warn: write('warn'),
  error: write('error'),
  debug: write('debug'),
  trace: write('debug'),
};

export { console };
