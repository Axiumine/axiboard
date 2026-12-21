// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { hasPlanTables, PLAN_METHODS } = require(srcPaths.file('src/main/plan-tables'));

const planDb = () => Object.fromEntries(Object.keys(PLAN_METHODS).map((name) => [name, () => null]));

test('a db with every plan method has the plan tables', () => {
  assert.equal(hasPlanTables(planDb()), true);
});

test('a db without one of them, or without any, has not', () => {
  for (const name of Object.keys(PLAN_METHODS)) assert.equal(hasPlanTables({ ...planDb(), [name]: undefined }), false, name);
  assert.equal(hasPlanTables({}), false);
});
