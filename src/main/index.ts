// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's entry: package.json "main" is out/main/index.js, the
// bundle esbuild builds from this file (scripts/build-main.mjs). app/entry.ts
// runs the first steps (the error handlers, --help and --version, the data
// folder, the single-instance lock) and then loads main.ts, which runs the
// startup in its order: the IPC registry, then everything else.
import { app, dialog } from 'electron';
import log from 'electron-log';
import { runEntry } from './app/entry';
import { holdDataFolder } from './data-lock';

// A test package keeps its own data folder (test-package.ts): set before anything reads AXIBOARD_DATA_DIR.
{
  const testPackage = require('./test-package') as typeof import('./test-package');
  testPackage.applyTestPackage(process.env, process.execPath, (require('node:os') as typeof import('node:os')).homedir());
}
runEntry({
  app,
  dialog,
  log,
  process,
  loadMain: () => {
    require('./main');
  },
  holdData: () => holdDataFolder('desktop'),
});
