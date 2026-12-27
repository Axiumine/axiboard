// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of the New project dialog's page (island.ts) has nothing to start: the dialog is imported by its callers.
import { expect, test } from 'vitest';
import { installNewProjectDialog } from './island';

test("installing the dialog's entry starts nothing", () => {
  const before = document.body.innerHTML;
  expect(() => {
    installNewProjectDialog();
  }).not.toThrow();
  expect(document.body.innerHTML).toBe(before);
});
