// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderOf, projectOf, sessionOf } from '../../src/ui/target';

test("a target gives the ids it has, and '' for those it has not", () => {
  const target = { projectId: 'p1', sessionId: 's1', folder: '/work/app' };
  assert.deepEqual([projectOf(target), sessionOf(target), folderOf(target)], ['p1', 's1', '/work/app']);
  assert.deepEqual([projectOf({}), sessionOf({}), folderOf({})], ['', '', '']);
});
