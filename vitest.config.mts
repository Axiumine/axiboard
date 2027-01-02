// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { buildClassic } from './testing/build-classic.mjs';
import { TEST_ENV } from './testing/test-locale.mjs';
import { ownTmp } from './testing/test-tmp.mjs';

// The classic copies of the shared modules some tests run (testing/build-classic.mjs).
buildClassic();

// The workers start after this, so they inherit the language and the time zone (testing/test-locale.mjs).
Object.assign(process.env, TEST_ENV);
// And a temporary folder of this run, removed when it ends (testing/test-tmp.mjs).
ownTmp();

/** R23g: xterm and its add-ons as stand-ins over a test's window globals (testing/xterm-globals.js says why). */
const xterm = (file: string): string => fileURLToPath(new URL(`./testing/xterm/${file}`, import.meta.url));

/**
 * R23g part c: every import of the registry of the page's editor and vendors (src/renderer/app/page-vendors.ts) is the
 * one bound to the test's window (testing/page-names/app/page-vendors-window.ts says why).
 */
const pageVendors = fileURLToPath(new URL('./testing/page-names/app/page-vendors-window.ts', import.meta.url));

// The React renderer's tests. The node:test suite in test/ runs separately
// (testing/run-node-tests.mjs).
export default defineConfig({
  resolve: {
    alias: [
      { find: /^\.[./]*\/(app\/)?page-vendors$/, replacement: pageVendors },
      { find: '@xterm/xterm', replacement: xterm('xterm.js') },
      { find: '@xterm/addon-fit', replacement: xterm('addon-fit.js') },
      { find: '@xterm/addon-web-links', replacement: xterm('addon-web-links.js') },
      { find: '@xterm/addon-search', replacement: xterm('addon-search.js') },
      { find: '@xterm/addon-unicode-graphemes', replacement: xterm('addon-unicode-graphemes.js') },
      { find: '@xterm/addon-webgl', replacement: xterm('addon-webgl.js') },
    ],
  },
  test: {
    include: ['src/renderer/**/*.test.tsx'],
    environment: 'jsdom',
    setupFiles: ['src/renderer/test-setup.ts'],
    // A limit is there to catch a hang, never a slow computer: the default of 5 s is passed by the heavier jsdom tests on
    // a busy one, and a case cut off leaves its page to the ones after it. The node:test suite gives each test ten minutes
    // for the same reason (testing/node-test-flags.mjs). The limit of a wait inside a test is in src/renderer/test-setup.ts.
    testTimeout: 300_000,
    hookTimeout: 300_000,
    expect: { poll: { timeout: 60_000 } },
    // What fails a run from outside of a test reaches Stryker as a plain object, which it prints with String(): that
    // throws, and the message is lost with it (the mutation job's dry run). It is given its words, and stays an error.
    onUnhandledError(error) {
      const text = `${error.name}: ${error.message}\n${error.stack ?? ''}\n${String(Reflect.get(error, 'VITEST_TEST_PATH') ?? '')}`;
      Object.defineProperty(error, 'toString', { configurable: true, value: () => text });
      // One is not a fault of a test: React's scheduler, shared by the files a worker runs, can do what was left of a
      // page after its DOM is gone, on a busy machine. Only that one is left out of the run.
      if (error.message === 'window is not defined' && (error.stack ?? '').includes('performWorkUntilDeadline')) return false;
      return undefined;
    },
    // npm run test:coverage (vitest run --coverage); scripts/check-coverage.ts reads the summary.
    coverage: {
      provider: 'v8',
      // The shared modules too: the renderer's tests run them, without what tsx adds to a module in the other suite.
      include: ['src/renderer/**/*.{ts,tsx}', 'shared/src/**/*.ts', 'src/common/installers/*.ts', 'src/common/shortcuts/*.ts'],
      exclude: ['**/*.test.tsx', '**/*.scenarios.ts', '**/*.generated.*', 'src/renderer/legacy/**', 'src/renderer/test-setup.ts'],
      reporter: ['json-summary', 'json', 'text-summary', 'lcovonly'],
      reportsDirectory: 'coverage/vitest',
    },
  },
});
