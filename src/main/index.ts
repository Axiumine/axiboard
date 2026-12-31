// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's entry: package.json "main" is out/main/index.js, the
// bundle esbuild builds from this file (scripts/build-main.mjs). app/entry.ts
// runs the first steps (the error handlers, --help and --version, the data
// folder, the single-instance lock) and then loads main.ts, which runs the
// startup in its order: the IPC registry, then everything else.
import { app, dialog } from 'electron';
import log from 'electron-log';
import { homedir } from 'node:os';
import { runEntry } from './app/entry';
import { holdDataFolder } from './data-lock';
import { applyTestPackage } from './test-package';

// A test package keeps its own data folder (test-package.ts): set before anything reads AXIBOARD_DATA_DIR.
applyTestPackage(process.env, process.execPath, homedir());
runEntry({
  app,
  dialog,
  log,
  process,
  loadMain: () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- main starts as it loads: only once entry has set the data folder and taken the lock
    require('./main');
  },
  holdData: () => holdDataFolder('desktop'),
});
