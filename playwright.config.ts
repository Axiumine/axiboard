// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Playwright: the end-to-end smoke tests of the real app (e2e/). `npm run test:e2e` runs them on the built app
// (npm run bundle first); AXIBOARD_E2E_EXECUTABLE=<path> runs them on a packaged executable instead (e2e/app.ts).
// A Linux machine without a display runs them under xvfb: `xvfb-run -a npm run test:e2e`.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  // One app at a time: each test starts its own Electron, and the runs stay the same from a laptop to a runner.
  workers: 1,
  fullyParallel: false,
  // A flaky test must fail, not pass on a second try.
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: Boolean(process.env.CI),
  outputDir: 'reports/e2e/results',
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'reports/e2e/html' }]]
    : [['list']],
});
