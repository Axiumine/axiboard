#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs the desktop's node:test suite with tsx loaded in every process
// (testing/node-test-env.mjs says how), so they can load .ts sources.
// --test-timeout (testing/node-test-flags.mjs): a test that never ends fails; a flag given here comes later and wins.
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
import { fileURLToPath } from 'node:url';
import { buildClassic } from './build-classic.mjs';
import { nodeTestEnv } from './node-test-env.mjs';
import { TEST_FLAGS } from './node-test-flags.mjs';
import { ownTmp } from './test-tmp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env, ...nodeTestEnv(root), TMPDIR: ownTmp() };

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
