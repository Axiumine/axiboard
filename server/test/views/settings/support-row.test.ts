// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two rows of Settings › Application that the first steps and the donation have.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstStepsRow } from '../../../src/views/first-steps/settings-row';
import { supportRow } from '../../../src/views/support/settings-row';

test('Set up Axiboard opens the first steps again, and Support the donation', () => {
  assert.deepEqual([firstStepsRow().opens, firstStepsRow().section], ['first-steps.steps', 'Application']);
  assert.deepEqual([supportRow().opens, supportRow().section], ['support.donate', 'Support']);
});
