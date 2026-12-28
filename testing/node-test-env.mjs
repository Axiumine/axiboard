// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The environment every process of the node:test suite starts with: the runner of the suite
// (testing/run-node-tests.mjs) and the Stryker test runner (testing/stryker/) share it.
// @ts-check
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TEST_ENV } from './test-locale.mjs';

/**
 * What is added to the environment of the caller. tsx is loaded in every process (the test files, the
 * `process.execPath -e` subprocesses they start and Electron run as Node all inherit NODE_OPTIONS), and
 * AXIBOARD_GUARD_FROM_SOURCE makes the root agent-guard.js stub run src/main/agent-guard.
 *
 * @param {string} root the repository, or the copy of it, that the tests run in
 */
export function nodeTestEnv(root) {
  const loader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href;
  // Blanks the export line esbuild adds to a module, which V8 counts as a branch never taken.
  const blankExports = fileURLToPath(new URL('./blank-export-annotation.cjs', import.meta.url));
  return {
    ...TEST_ENV,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${loader}`, `--require=${blankExports}`].filter(Boolean).join(' '),
    // tsx compiles with this tsconfig (renderer .tsx included, JSX automatic): the one of the tree under test, as it
    // applies only to the files its include matches.
    TSX_TSCONFIG_PATH: join(root, 'testing', 'tsconfig.node-tests.json'),
    AXIBOARD_GUARD_FROM_SOURCE: '1',
  };
}
