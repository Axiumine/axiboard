// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/session-control-guards.ts: the app a control was not given, and a squad member's name.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ABSENT_APP, squadNameOf } = require(srcPaths.file('src/main/session-control-guards'));

test('whatever is asked of an app that is not there fails', () => {
  const { screen, ...rest } = ABSENT_APP;
  for (const ask of [...Object.values(rest), ...Object.values(screen)]) assert.throws(() => ask(), TypeError);
});

test('a member of a squad has a name', () => {
  assert.equal(squadNameOf('lead'), 'lead');
  for (const none of [null, undefined]) assert.throws(() => squadNameOf(none), TypeError);
});
