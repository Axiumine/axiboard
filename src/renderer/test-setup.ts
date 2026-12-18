// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Vitest setup for the renderer's component tests: jest-dom's matchers
// (toBeInTheDocument, toHaveClass...) and a clean DOM after every test.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { resetTabState } from './views/factory/tab-state';

afterEach(() => {
  cleanup();
  // What the Factory tab keeps outside its root belongs to one test.
  resetTabState();
});
