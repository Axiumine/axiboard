// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/git-ref-name.ts: why git would not take a remote's name.
const test = require('node:test');
const assert = require('node:assert/strict');
const { remoteNameError } = require('../shared/src/git-ref-name.ts');

test('a remote is named with letters, digits, dots, underscores and hyphens, and not with a hyphen first', () => {
  assert.equal(remoteNameError('origin'), null);
  for (const name of ['', '-x', 'a/b']) assert.equal(typeof remoteNameError(name), 'string', name);
});
