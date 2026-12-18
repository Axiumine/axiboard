#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs the desktop's node:test suite with tsx loaded in every process: the
// test files, the `process.execPath -e` subprocesses they start and Electron
// run as Node all inherit NODE_OPTIONS, so they can load .ts sources.
// TSX_TSCONFIG_PATH points tsx at testing/tsconfig.node-tests.json.
// AXIBOARD_GUARD_FROM_SOURCE makes the root agent-guard.js stub run
// src/main/agent-guard instead of the built out/main/agent-guard.js.
// --test-timeout and --test-force-exit (testing/node-test-flags.mjs): a test that never ends fails, and a file that
// leaves a handle open exits; a flag given here comes later and wins.
// --no-sparkplug (passed on to every test file's process): with V8's baseline
// compiler, a GC while a large classic bundle runs in a vm context sometimes
// crashes the process (SIGSEGV in ClearStaleLeftTrimmedPointerVisitor, from
// BaselineOutOfLinePrologue, Node 24): the file then fails with no failing
// test. Many tests evaluate such bundles once per page; without Sparkplug,
// 0 crashes in 256 loaded runs of one of them, against 2-10 in 64 with it.
//
//   node testing/run-node-tests.mjs                     every test/**/*.test.js
//   node testing/run-node-tests.mjs test/a.test.js ...  only those
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildClassic } from './build-classic.mjs';
import { TEST_FLAGS } from './node-test-flags.mjs';
import { TEST_ENV } from './test-locale.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(root, 'package.json'));
const loader = pathToFileURL(require.resolve('tsx')).href;

const importFlag = `--import=${loader}`;
// Blanks the export line esbuild adds to a module, which V8 counts as a branch never taken.
const blankExports = `--require=${join(root, 'testing', 'blank-export-annotation.cjs')}`;
const nodeOptions = [process.env.NODE_OPTIONS, importFlag, blankExports].filter(Boolean).join(' ');
// tsx compiles with this tsconfig (renderer .tsx included, JSX automatic).
const tsconfig = join(root, 'testing', 'tsconfig.node-tests.json');
const env = { ...process.env, ...TEST_ENV, NODE_OPTIONS: nodeOptions, TSX_TSCONFIG_PATH: tsconfig, AXIBOARD_GUARD_FROM_SOURCE: '1' };

// The classic copies of the shared modules some tests run (testing/build-classic.mjs).
buildClassic();

const args = process.argv.slice(2);
const flags = args.filter((a) => a.startsWith('--'));
const files = args.filter((a) => !a.startsWith('--'));
const result = spawnSync(process.execPath, ['--no-sparkplug', '--test', ...TEST_FLAGS, ...flags, ...(files.length ? files : ['test/**/*.test.js'])], {
  cwd: root,
  env,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
