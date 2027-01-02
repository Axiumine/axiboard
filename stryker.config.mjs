// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// StrykerJS: mutation testing of the renderer, as the vitest suite sees it (`npm run test:mutation`).
//
// Coverage of this gate: the vitest part only (src/renderer/**/*.test.tsx, jsdom). The main process, the workers, the
// preload, shared/ and the scripts are tested by the node:test suite (test/**/*.test.js), which has no Stryker runner,
// so their mutants are not tried here.
//
// Scope: the whole renderer is about 100 000 mutants, and the vitest suite reaches only some of it well, so `mutate`
// lists folders: the shared UI, the state, the theme, the Node Knowledge tab and the Worktrees tab (the first ones),
// then the views new project, schedules, stopped session, stats, plans, session settings, donate, star, dialogs and
// transcript, then web, task manager, commands, settings, actions and project files. That is 39 000 mutants. A cold run
// with 8 test runners takes about 5 hours 20 minutes on a 24-core runner, and an estimated 10 hours on a 10-core one,
// under the 720 minutes of the release's job; a run with nothing changed takes minutes (the incremental file keeps the
// results). The git graph (13 000 mutants) is left out: with it a cold run would not end in time on a 10-core runner.
// Widen it one folder at a time, and time the run (Integration suite, with mutation testing).
//
// No TypeScript checker: its planning step grows faster than the number of mutants (2 800 mutants: 1 minute; 8 000:
// more than 20 minutes; the whole renderer: no end after 10), so a mutant that does not compile is run and killed or
// not like any other (28% of them are compile errors, which the checker would have dropped from the score). To try
// it, add `checkers: ['typescript']` with `tsconfigFile: 'tsconfig.renderer.json'` and a smaller `mutate`.
// @ts-check
import { availableParallelism } from 'node:os';

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'vitest',
  // Stryker's default pool is `threads`; some golden tests (git graph, git changes) read the DOM before a lazy
  // module has loaded and fail in a worker thread. Vitest's own default, `forks`, is what the suite is written for.
  vitest: { configFile: 'vitest.config.mts', pool: 'forks' },
  checkers: [],
  mutate: [
    'src/renderer/ui/**/*.{ts,tsx}',
    'src/renderer/state/**/*.{ts,tsx}',
    'src/renderer/theme/**/*.{ts,tsx}',
    'src/renderer/views/knowledge/**/*.{ts,tsx}',
    'src/renderer/views/worktrees/**/*.{ts,tsx}',
    'src/renderer/views/new-project/**/*.{ts,tsx}',
    'src/renderer/views/schedules/**/*.{ts,tsx}',
    'src/renderer/views/stopped-session/**/*.{ts,tsx}',
    'src/renderer/views/stats/**/*.{ts,tsx}',
    'src/renderer/views/plans/**/*.{ts,tsx}',
    'src/renderer/views/session-config-form/**/*.{ts,tsx}',
    'src/renderer/views/donate/**/*.{ts,tsx}',
    'src/renderer/views/star/**/*.{ts,tsx}',
    'src/renderer/views/dialogs/**/*.{ts,tsx}',
    'src/renderer/views/transcript/**/*.{ts,tsx}',
    'src/renderer/views/web/**/*.{ts,tsx}',
    'src/renderer/views/task-manager/**/*.{ts,tsx}',
    'src/renderer/views/commands/**/*.{ts,tsx}',
    'src/renderer/views/settings/**/*.{ts,tsx}',
    'src/renderer/views/actions/**/*.{ts,tsx}',
    'src/renderer/views/project-files/**/*.{ts,tsx}',
    '!src/renderer/**/*.test.{ts,tsx}',
    '!src/renderer/**/*.scenarios.{ts,tsx}',
    '!src/renderer/**/*.generated.*',
    '!src/renderer/**/*.d.ts',
    '!src/renderer/legacy/**',
    '!src/renderer/test-setup.ts',
  ],
  coverageAnalysis: 'perTest',
  // One test runner a core, but one. Capped: each holds a jsdom and its modules, about 1 GB, and a runner of ours may use
  // 20 GB in all, the files of a temporary folder in memory included (.github/actions/mutation puts it on the disk).
  // STRYKER_CONCURRENCY: a job that knows its machine has more to give (the release, on runner4).
  concurrency: Number(process.env.STRYKER_CONCURRENCY) || Math.max(1, Math.min(10, availableParallelism() - 1)),
  // A test runner grows with each mutant: about 1.5 GB after some 900 of them. A new one takes its place before that.
  maxTestRunnerReuse: 400,
  // A static mutant (in a top-level initialiser) needs the whole suite for each run: 6% of the mutants, 88% of the time.
  ignoreStatic: true,
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  tempDirName: '.stryker-tmp',
  cleanTempDir: true,
  ignorePatterns: ['out', 'dist', 'reports', 'coverage', '.git', 'build', 'playwright-report', 'test-results'],
  // Only our own code gets `// @ts-nocheck`: the scripts of the catalog's skills are texts, marked as read (test/agent-catalog-files.test.js).
  disableTypeChecks: '{src,shared,test,testing,scripts}/**/*.{js,jsx,ts,tsx,mjs,mts,cjs,cts}',
  // The preprocessor that switches type checks off parses every file of the project, the two above included.
  warnings: { preprocessorErrors: false },
  reporters: ['clear-text', 'progress', 'html'],
  // The log holds the score table; the survivors and the tests that missed them are in the HTML report.
  clearTextReporter: { reportTests: false, reportMutants: false, skipFull: true },
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  thresholds: { high: 90, low: 85, break: 85 },
  // The dry run is the whole suite under coverage in one test runner: over 20 minutes on a 10-core runner.
  dryRunTimeoutMinutes: 60,
};
