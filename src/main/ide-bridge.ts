// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE bridge's process (ide-bridge-server.ts): Axiboard starts it with
// ELECTRON_RUN_AS_NODE, detached, and it outlives Axiboard while sessions use
// it. Built as out/main/ide-bridge.js.
//
//   ide-bridge.js --data-dir <folder> --ide-dir <~/.claude/ide> --version <app version>
//
// Its own log is <data folder>/ide-bridge.log, kept short. A kill (SIGTERM,
// SIGINT) keeps the servers for the next bridge, as a handover does.
import fs from 'node:fs';
import { fieldsOf } from '../common/unknown-values';
import { bridgeFiles } from './ide-bridge-protocol';
import { createIdeBridge } from './ide-bridge-server';

const LOG_LIMIT = 512 * 1024;

function argument(name: string): string {
  const at = process.argv.indexOf(`--${name}`);
  const value = at >= 0 ? process.argv[at + 1] : undefined;
  if (!value) {
    process.stderr.write(`ide-bridge: --${name} is missing\n`);
    process.exit(2);
  }
  return value;
}

const dataDir = argument('data-dir');
const ideDir = argument('ide-dir');
const version = argument('version');
const logFile = bridgeFiles(dataDir).log;

try {
  if (fs.statSync(logFile).size > LOG_LIMIT) fs.rmSync(logFile, { force: true });
} catch {
  // No log yet, or one that cannot be looked at: the bridge writes on.
}

function write(level: string, message: string): void {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] [${level}] ${message}\n`, { mode: 0o600 });
  } catch {
    // A log that cannot be written stops nothing, and there is nowhere else to say it.
  }
}

/** What was thrown says: its message, or itself where it has none. */
function saidBy(err: unknown): string {
  const { message } = fieldsOf(err);
  const said = String(message);
  return message === null || message === undefined ? String(err) : said;
}

const log = {
  info: (message: string) => write('info', message),
  error: (message: string, err?: unknown) => write('error', err ? `${message}: ${saidBy(err)}` : message),
};

const bridge = createIdeBridge({
  dataDir,
  ideDir,
  version,
  log,
  exit: (code) => {
    // The last writes on the sockets go out first.
    setTimeout(() => process.exit(code), 50);
  },
});

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void bridge.shutdown(true);
  });
}
process.on('uncaughtException', (err) => log.error('uncaught', err));
process.on('unhandledRejection', (err) => log.error('unhandled', err));

bridge.start().then(
  (started) => {
    if (!started) {
      log.info('another bridge already runs for this data folder');
      process.exit(0);
    }
  },
  (err: unknown) => {
    log.error('could not start', err);
    process.exit(1);
  },
);
