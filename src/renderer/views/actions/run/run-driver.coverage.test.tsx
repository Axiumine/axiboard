// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The steps of the run scenarios: a step the driver does not know is refused by name.
// Run: npx vitest run src/renderer/views/actions/run/run-driver.coverage.test.tsx
import { expect, test, vi } from 'vitest';
import { drive } from './run-driver';
import type { Outside, View } from './run-driver';

test('an unknown step stops the scenario', async () => {
  const view: View = {
    document: document.implementation.createHTMLDocument(''),
    fake: { take: () => [] },
    html: () => '',
    click: vi.fn(() => Promise.resolve()),
    input: vi.fn(() => Promise.resolve()),
    keydown: vi.fn(() => Promise.resolve()),
    tick: vi.fn(() => Promise.resolve()),
  };
  const outside: Outside = { usageTab: () => Promise.resolve(), menuItem: () => Promise.resolve(), menu: () => Promise.resolve([]) };
  await expect(drive(view, ['graph-toggle', 'no-such-step'], outside)).rejects.toThrow('unknown step no-such-step');
});
