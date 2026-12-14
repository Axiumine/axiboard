// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The test object of the end-to-end specs: `axiboard` is the running app, and `home` the folder it lives in.
//
// After each test the fixture quits the app, attaches what helps to see why a test failed (a screenshot of the main
// window and the app's log), removes the temporary folders and fails the test when a window threw or logged an error.
import { test as base, expect } from '@playwright/test';
import { launchApp, makeHome, removeHome, type AxiboardApp } from './app';

interface Fixtures {
  /** A new temporary home folder (the app's data folder is inside it), removed after the test. */
  home: string;
  /** The app, started on `home`. */
  axiboard: AxiboardApp;
}

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixture's dependencies from this destructuring.
  home: async ({}, use) => {
    const home = makeHome();
    try {
      await use(home);
    } finally {
      removeHome(home);
    }
  },
  axiboard: async ({ home }, use, testInfo) => {
    const running = await launchApp(home);
    try {
      await use(running);
      if (testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('main-window', { body: await running.page.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' });
        await testInfo.attach('app-log', { body: running.log.join('\n'), contentType: 'text/plain' });
      }
    } finally {
      await running.close();
    }
    expect(running.errors, 'the windows threw or logged no error').toEqual([]);
  },
});

export { expect };
