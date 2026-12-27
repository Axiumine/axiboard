// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vitest setup for the renderer's component tests: jest-dom's matchers
// (toBeInTheDocument, toHaveClass...) and a clean DOM after every test.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach } from 'vitest';
import { resetTabState } from './views/factory/tab-state';

afterEach(() => {
  cleanup();
  // What the Factory tab keeps outside its root belongs to one test.
  resetTabState();
});

// Taken before any test can fake the timers.
const nextMacrotask = setImmediate;

// React queues work that reads `window` (the passive effects of a commit, run by its scheduler). Let it run before the
// file's DOM is torn down: on a slow runner it otherwise fires afterwards and fails the run with "window is not defined".
afterAll(
  () =>
    new Promise<void>((resolve) => {
      nextMacrotask(() => nextMacrotask(() => resolve()));
    }),
);
