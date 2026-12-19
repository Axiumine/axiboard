// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Folder select of the factory's run dialog (src/renderer/legacy/factory.css): it grew to the longest path among its options
// and stuck out past the dialog's padding. It takes the width of the dialog and cuts a long path short inside itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the Folder select of the run dialog never grows past the dialog', () => {
  const field = rule('.fx-folder-field');
  assert.equal(field.display, 'flex');
  assert.equal(field['min-width'], '0');
  const select = rule('.fx-folder-field .settings-select');
  assert.equal(select['min-width'], '0');
  assert.equal(select['max-width'], '100%');
  assert.equal(select.flex, '1 1 auto');
});
