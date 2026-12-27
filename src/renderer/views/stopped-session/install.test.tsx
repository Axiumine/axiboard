// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stopped session panel's install step: its state starts clean.
import { beforeEach, expect, test, vi } from 'vitest';

const reset = vi.hoisted(() => vi.fn());
vi.mock('./stopped-session', () => ({ resetStoppedSession: reset }));

import { installStoppedSession } from './install';

beforeEach(() => {
  reset.mockClear();
});

test('installing the panel resets its state once', () => {
  installStoppedSession();
  expect(reset).toHaveBeenCalledOnce();
});
