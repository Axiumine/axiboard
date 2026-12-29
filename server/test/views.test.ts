// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views the shell offers: one list, each view under an id of its own that names its area.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_VIEWS } from '../src/views/index';

test('every view has an id of its own, of the form area.name, and a title', () => {
  const ids = ALL_VIEWS.map((view) => view.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const view of ALL_VIEWS) {
    assert.match(view.id, /^[a-z-]+\.[a-z-]+$/);
    assert.notEqual(view.title, '');
  }
});
