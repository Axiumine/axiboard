// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main process's entry: package.json "main" is out/main/index.js, the
// bundle esbuild builds from this file (scripts/build-main.mjs). main.ts still
// runs the whole startup in its order: cli-flags first, then the IPC registry,
// then the data folder (app-paths.ts), then everything else.
// A test package keeps its own data folder (test-package.ts): set before anything reads AXIBOARD_DATA_DIR.
{
  const testPackage = require('./test-package') as typeof import('./test-package');
  testPackage.applyTestPackage(process.env, process.execPath, (require('node:os') as typeof import('node:os')).homedir());
}
require('./main');
