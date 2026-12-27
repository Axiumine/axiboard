// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Remote while its code changes: Metro serves the app (with reload on
// save) and Electron shows it, with data of its own (~/.axiboard-remote-dev).
//
//   npm run desktop:dev

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(desktop, '..');
const url = 'http://localhost:8081/';

const run = (command, args, options) => spawn(command, args, { stdio: 'inherit', ...options });
const metro = run(process.execPath, [join(root, 'node_modules/expo/bin/cli'), 'start', '--web', '--port', '8081', '--localhost'], { cwd: root, env: { ...process.env, BROWSER: 'none' } });
const stop = () => {
  metro.kill();
};
process.on('SIGINT', stop);

process.argv.push('--shell');
await import('./build.mjs');
for (let tries = 0; ; tries++) {
  try {
    if ((await fetch(url)).ok) break;
  } catch {
    /* Metro is still starting */
  }
  if (tries > 120) {
    stop();
    throw new Error('Metro did not start');
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
const electron = createRequire(join(desktop, 'package.json'))('electron');
run(electron, ['.'], {
  cwd: desktop,
  env: { ...process.env, AXIBOARD_REMOTE_URL: url, AXIBOARD_REMOTE_DATA_DIR: process.env.AXIBOARD_REMOTE_DATA_DIR || join(homedir(), '.axiboard-remote-dev') },
}).on('exit', stop);
