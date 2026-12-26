// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// StrykerJS: mutation testing of the renderer, as the vitest suite sees it (`npm run test:mutation`).
//
// Coverage of this gate: the vitest part only (src/renderer/**/*.test.tsx, jsdom). The main process, the workers, the
// preload, shared/ and the scripts are tested by the node:test suite (test/**/*.test.js), which has no Stryker runner,
// so their mutants are not tried here.
//
// Scope: the whole renderer is about 100 000 mutants, which no run finishes in a sensible time, and the vitest suite
// reaches only some of it (the shell, the sidebar and the editor are covered by the node:test suite and the goldens
// of other folders), so `mutate` lists the folders the vitest suite covers best (90% of the lines or more, measured
// with @vitest/coverage-v8): the shared UI, the state, the theme, the Node Knowledge tab and the Worktrees tab
// (11 000 mutants, score 76.8), then the views at 95% or more (new project, schedules, stopped session, stats, plans,
// session settings, donate, dialogs, transcript: 5 000 mutants, score 81.8, 9 minutes with 16 workers). That is
// 16 000 mutants: a cold run takes about an hour and a quarter, a run with nothing changed two minutes (the
// incremental file keeps the results). Widen it one folder at a time, from the folders with the most coverage, and
// time the run: the incremental file keeps the results of the others.
//
// No TypeScript checker: its planning step grows faster than the number of mutants (2 800 mutants: 1 minute; 8 000:
// more than 20 minutes; the whole renderer: no end after 10), so a mutant that does not compile is run and killed or
// not like any other (28% of them are compile errors, which the checker would have dropped from the score). To try
// it, add `checkers: ['typescript']` with `tsconfigFile: 'tsconfig.renderer.json'` and a smaller `mutate`.
// @ts-check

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
  // A static mutant (in a top-level initialiser) needs the whole suite for each run: 6% of the mutants, 88% of the time.
  ignoreStatic: true,
  incremental: true,
  incrementalFile: 'reports/stryker-incremental.json',
  tempDirName: '.stryker-tmp',
  cleanTempDir: true,
  ignorePatterns: ['out', 'dist', 'reports', 'coverage', '.git', 'build', 'playwright-report', 'test-results'],
  // The preprocessor that switches type checks off parses every file of the project, the two above included.
  warnings: { preprocessorErrors: false },
  reporters: ['clear-text', 'progress', 'html'],
  // The log holds the score table; the survivors and the tests that missed them are in the HTML report.
  clearTextReporter: { reportTests: false, reportMutants: false, skipFull: true },
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  thresholds: { high: 85, low: 76, break: 76 },
  // The dry run is the whole suite under coverage in one test runner: over 20 minutes on a 10-core runner.
  dryRunTimeoutMinutes: 60,
};
