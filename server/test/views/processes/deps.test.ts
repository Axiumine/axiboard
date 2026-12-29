// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as turn } from 'node:timers/promises';
import { launch } from '../../../src/views/processes/deps';

test('what an action did not say itself becomes a notice', async () => {
  const told: string[] = [];
  const dialogs = {
    notice: (text: string) => {
      told.push(text);
    },
  };
  launch(dialogs, Promise.reject(new Error('broke')));
  launch(dialogs, Promise.resolve());
  await turn();
  assert.deepEqual(told, ['broke']);
});
