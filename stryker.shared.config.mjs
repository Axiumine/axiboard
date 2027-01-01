// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// StrykerJS: mutation testing of shared/src, as the node:test suite sees it (`npm run test:mutation:shared`), with the
// test runner of testing/stryker/. The renderer is in stryker.config.mjs.
//
// Tests run: the files of test/ that load a module of shared/src by its path. Code of shared/ that only other tests
// reach (through src/main) shows as not covered. A test file is one test: a mutant runs the files that reach it until
// one fails.
//
// Not mutated: the data of the built-in themes and their licences, thousands of colour strings that no test compares.
// @ts-check
import { readdirSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';

/** A `require`, `import` or testing/paths.js `file` of a module of shared/src, or an `import … from` one. */
const LOADS_SHARED = /(?:\brequire|\bimport|\.file)\([^)\n]*shared\/src\/|\bfrom ['"][^'"\n]*shared\/src\//;

const testFiles = readdirSync('test')
  .filter((name) => name.endsWith('.test.js'))
  .map((name) => `test/${name}`)
  .filter((file) => LOADS_SHARED.test(readFileSync(file, 'utf8')));

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  plugins: ['./testing/stryker/node-test-runner.mts'],
  testRunner: 'node-test',
  nodeTest: { testFiles },
  checkers: [],
  mutate: ['shared/src/**/*.ts', '!shared/src/app-theme-data*.ts', '!shared/src/app-theme-licenses.ts'],
  coverageAnalysis: 'perTest',
  // One test runner a core, but one. Capped: each file is a process of its own, and some start more.
  // STRYKER_CONCURRENCY: a job that knows its machine has more to give (the release, on runner4).
  concurrency: Number(process.env.STRYKER_CONCURRENCY) || Math.max(1, Math.min(20, availableParallelism() - 1)),
  incremental: true,
  incrementalFile: 'reports/stryker-incremental-shared.json',
  tempDirName: '.stryker-tmp',
  cleanTempDir: true,
  ignorePatterns: ['out', 'dist', 'reports', 'coverage', '.git', 'playwright-report', 'test-results'],
  // Only our own code gets `// @ts-nocheck`: the scripts of the catalog's skills are texts, marked as read (test/agent-catalog-files.test.js).
  disableTypeChecks: '{src,shared,test,testing,scripts}/**/*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}',
  // The preprocessor that switches type checks off parses every file of the project.
  warnings: { preprocessorErrors: false },
  reporters: ['clear-text', 'progress', 'html'],
  clearTextReporter: { reportTests: false, reportMutants: false, skipFull: true },
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  // Just under the score of the first full run, 74.24 (docs/quality-gates.md). Raise it when the score of a full run
  // rises, never lower it.
  thresholds: { high: 90, low: 85, break: 74 },
  dryRunTimeoutMinutes: 30,
  // A file is a process of its own, and on a loaded runner its start alone takes seconds.
  timeoutMS: 20_000,
};
